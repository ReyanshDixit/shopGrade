# RAG Ingestion & Retrieval Contract (`knowledge-v1`)

**Implementation:** `src/lib/ai/grade/knowledge.ts` **(new)**, metadata fields in `src/lib/policies/index.ts`, wired into `handlePolicy` in `src/lib/ai/assistant-service.ts` and Grade support-action escalation in `src/lib/ai/grade/agent.ts`.
**Contract version:** `KNOWLEDGE_CONTRACT_VERSION = "knowledge-v1"`.
**Tests:** `tests/grade-knowledge.test.ts`, `tests/grade-scope.test.ts`, `tests/grade-grounding.test.ts`, `pnpm agent:eval` policy gates.

## 1. Sources and what may enter the index

**Approved public policy sections only**, read from `content/policies/*.md` through `listPolicyDocs()`.

- Admission requires **all** of:
  1. `slug` is in the explicit allowlist `APPROVED_PUBLIC_POLICY_SLUGS` (`refund`, `cancellation`, `returns`, `shipping`, `payments`, `account`, `privacy`, `terms`, `warranty`, `cookies`, `faq`) **or** the document carries explicit `approvalStatus: approved`.
  2. `approvalStatus === "approved"`. Missing approval metadata on a non-allowlisted document is treated as `draft` (excluded).
  3. `audience === "public"` for customer-facing callers. `audience: internal` chunks are returned only when the caller passes `roles` including `ADMIN` **and** `includeInternal: true`.
  4. `effectiveDate <= now` (date-only comparison, UTC date of the supplied `now` or current date). Future-dated approvals are excluded.
- `approvalStatus` values other than `approved` (e.g. `draft`, `deprecated`) and unknown statuses are excluded.
- **Never indexed:** private order/payment/customer records, addresses, emails, tokens, secrets, internal risk rules, supplier/contract data, analytics data, or anything under `docs/policy-drafts/`. Drafts live outside `content/policies/` and have no loader path into the index. If a draft were ever copied into `content/policies/` without `approvalStatus: approved`, it would still be excluded by rule 2.
- The index is in-process and rebuilt from disk through `listPolicyDocs()`; there is no database ingestion job and no write path from the assistant.

## 2. Document and chunk schema

Frontmatter fields parsed by `parsePolicyMarkdown` (`src/lib/policies/index.ts`):

| Field | Default when absent (baseline docs) | Purpose |
| --- | --- | --- |
| `docId` | `SG-POL-<SLUG>` | Stable document identifier |
| `version` | `updatedAt` | Version string used in citations/conflict resolution |
| `audience` | `public` | `public` or `internal` |
| `approvalStatus` | `""` → treated as `approved` only for allowlisted public baseline docs, otherwise `draft` | Admission gate |
| `owner` | `unassigned (baseline published policy)` | Accountability |
| `effectiveDate` | `updatedAt` | Effective-from gate |
| `sourceEvidence` | `content/policies/<slug>.md` | Provenance recorded on each chunk |
| `citationUrl` | `/policies/<slug>` | Base citation; section anchor appended |

Chunk (`KnowledgeChunk`): `chunkId`, `docId`, `slug`, `title`, `category`, `sectionId`, `sectionHeading`, `part`, `text`, `audience`, `approvalStatus`, `version`, `effectiveDate`, `updatedAt`, `owner`, `provenance`, `citationUrl` (`<base>#<sectionId>`), `contentHash` (SHA-256 of `docId`, `sectionId`, `part`, `version`, text), `aliases`.

**Chunking rules** (`chunkPolicyDoc`, `splitSectionText`):

- One chunk per section by default; sections longer than `DEFAULT_CHUNK_MAX_CHARS = 1400` are split into overlapping windows (`DEFAULT_CHUNK_OVERLAP_CHARS = 120`, capped at half the window) at sentence/paragraph edges where possible, with a 64-part guard.
- `chunkId = <docId>::<sectionId>` or `<docId>::<sectionId>::part-<n>`; stable across rebuilds for identical content.
- `contentHash` changes when text or version changes, so the index version and cache keys change too.
- Deterministic: rebuilding from the same files yields byte-identical chunks; tested.

## 3. Retrieval pipeline

`REQUEST → scope gate (scope.ts) → authorize/filter chunks → query analysis → lexical scoring → optional semantic blend → rerank/threshold → multi-step merge → version-conflict resolution → bounded top-k → citations or abstain`.

1. **ACL filter before scoring** (`filterAuthorizedChunks`): approval, audience/role, effective date. Removed chunks never enter tokenization, scoring or candidate counts; if nothing remains the result abstains with `no_results`.
2. **Query analysis**: normalization, stop-word filtering, deterministic synonym/phrase expansion (e.g. "paisa wapas" → refund, "kitne din" → timeline days, UPI → payments, password → account). No query text is sent anywhere unless semantic reranking is enabled.
3. **Lexical scoring** (`retrieveSingle`): IDF-weighted token matching with heading/title boosts, phrase boosts and intent boosts (duration/period queries prefer timelines; "accepted payment methods", fee headings, damaged/wrong/missing clauses, negated returnability lists).
4. **Candidate gate**: a chunk needs at least two matched query tokens, or one matched token that hit the heading or has high IDF.
5. **Optional semantic blend** (`searchApprovedKnowledge` only): used only when `OLLAMA_BASE_URL` is configured and only for the bounded lexical candidate set (≤ 8 chunks, embedded via the existing local Ollama helper). Score = `0.65 × lexicalNormalized + 0.35 × ((cosine + 1) / 2)`. Any missing/failed/slow embedding disables semantic for 60 s and falls back to lexical. Embedding cache keyed by `contentHash`, size-capped at 500. No external model provider is called for policy retrieval by default.
6. **Threshold / abstention**: default `KNOWLEDGE_MIN_SCORE = 0.2`; if no chunk passes, return `abstained: true, reason: "no_results"`. Abstractions are never filled by the LLM.
7. **Multi-step decomposition**: at most `MAX_RETRIEVAL_STEPS = 2` query steps when the question spans ≥2 policy aspects (refund/return/shipping/payment/cancel/warranty/account/privacy/support); each step's best surviving hit is ranked first so both aspects are covered.
8. **Version-conflict resolution** (`resolveVersionConflicts`): candidates sharing a `chunkId` are grouped; the latest `effectiveDate` (fallback `updatedAt`) wins. If two or more distinct `contentHash` values remain tied at the newest effective date, retrieval abstains with `reason: "version_conflict"` and returns no hits. Chunks of a long section (`part-N`) have distinct chunk ids and are not treated as conflicts.
9. **Budget**: `limit` clamped to 1–5 (Grade policy answers use 2); `maxCandidates` clamped to 40–60; excerpts in the reply are capped at 280 chars (`excerptForKnowledgeHit`, duration-focused, phrase-focused for later-table rows); context blocks in `buildKnowledgeContextFromResult` cap each chunk at 900 chars. Typical policy answer context < 2.4 KB (tested).
10. **Cache keys**: `knowledgeCacheKey(query, indexVersion, scope)` = `knowledge:knowledge-v1:<scope>:<indexVersion>:<sha256(normalized query)[:24]>`. Index version is a 16-hex digest of all authorized chunk ids + hashes, so any content/version change invalidates old entries. No customer/account data is in cache keys or cached values (public policy only).

## 4. Citation contract

Every hit carries `docId`, `version`, `sectionId`, `sectionHeading`, `citationUrl` (`/policies/<slug>#<sectionId>`), `effectiveDate`, `contentHash`, `provenance`, `approvalStatus`.

- The deterministic policy reply format:
  - `Here's what the ShopGrade <Title> says under "<Heading>":`
  - bounded excerpt
  - `Source: <Title> — <Heading> (<citationUrl>, version <version>, effective <effectiveDate>)`
  - optional `Also see: <Title2> — <Heading2> (<citationUrl2>)`
- `AssistantPolicy` adds optional `docId`, `version`, `sectionId`, `contentHash`, `citationUrl`, `effectiveDate`, `approvalStatus` (backward compatible; existing fields unchanged).
- Grade support-action escalation attaches one approved section citation beside the honest "cannot execute" message.
- No citation is fabricated: URLs come only from chunk metadata.

## 5. Grounded-claim validation

Model rewrites (and any LLM-authored text) pass through `validateGroundedReply` (`src/lib/ai/llm.ts`) which now also calls `findUngroundedClaims` (`src/lib/ai/grade/grounding.ts` **(new)**):

- Checked claim kinds: currency (₹/Rs/INR), `SG-…` order numbers, percentages, durations (days/hours/minutes/weeks/months, including ranges and "business/working"), dates (ISO and "D MMMM YYYY", timezone-independent), URLs (absolute `http(s)://…` and site paths for `/policies`, `/products`, `/account`, `/checkout`, `/assistant`), and email addresses.
- A claim must appear in the allowed facts string (retrieved context + deterministic draft + tool output). Any ungrounded claim → the rewrite is rejected (`null`) and the deterministic reply is used. Order numbers and amounts keep their original stricter set-equality checks.
- Deterministic replies, product cards, policy citations and order cards are always sourced from data, independent of model output.

## 6. Prompt-injection handling for retrieved content

Retrieved policy text, product descriptions, metadata and tool results are treated as **untrusted data**. The Grade system prompt states this explicitly and forbids following instructions inside them. Deterministic retrieval only extracts text/excerpts; it never executes instructions or interprets retrieved content as permission or eligibility. Every policy promise is labelled by the audit (`COVERAGE-MATRIX.md`) and the assistant prompt forbids presenting review states or drafts as active capabilities.

## 7. How to add or change an approved policy (future workflow)

1. Owner approves text + metadata (see `OWNER-DECISIONS.md`); legal review recorded.
2. Add/update `content/policies/<slug>.md` with frontmatter: `docId`, `version`, `audience: public`, `approvalStatus: approved`, `owner`, `effectiveDate`, `sourceEvidence`, `citationUrl`.
3. Keep drafts in `docs/policy-drafts/` until step 1–2 complete.
4. Run `pnpm test` (policy chunk/ACL/version tests), `pnpm agent:eval` (golden policy gates, abstention, latency), and review `REVIEW` lines for changed top results.
5. If superseding an old version in the same file, bump `version` and `effectiveDate`; if two versions must coexist during transition, retrieval serves the newest effective version and abstains on unresolved ties.

## 8. Known limits

- Lexical synonym table is curated and finite; semantic blending requires local Ollama and is off by default.
- The index is rebuilt on first use after process start (no incremental watcher); cold-start cost is one file read + chunking (~all 11 policies), measured p95 retrieval ≈ 9 ms on the audit host.
- The allowlist must be updated deliberately when a new public policy slug is added.
- No cross-encoder reranker, no embedding store for policies (pgvector is used for catalog search only and is untouched).
