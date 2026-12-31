# Policy/RAG Upgrade Report — Grade Assistant

- **Repo**: `/Users/apple/shopGrade` (`https://github.com/ReyanshDixit/shopGrade.git`)
- **Feature branch**: `feat/grade-policy-rag-upgrade` (from `main` at `f15887bc9421f9fda52bf321f95c1caa1814d3bf`; implementation commit `2654725`)
- **Pull request**: https://github.com/ReyanshDixit/shopGrade/pull/6 (open, **not merged** — owner review required)
- **Audit date**: 2026-12-31
- **Mode**: offline/local only; no external API calls, no paid services, no production data, no real payment/refund operations, no `.env` reads, no edits outside this repo.

## Checkpoint 1 — Audit, baseline, drafts (completed)

- Baseline recorded at `f15887b`: `pnpm lint` exit 0, `tsc --noEmit` exit 0, `pnpm test` 29 files / 255 tests passed, `pnpm build` exit 0, `pnpm agent:eval` catalog `hitRate=1.000 MRR=1.000 scopePrecision=1.000` + 7/7 conversation cases.
- Measured baseline policy retrieval on a frozen 25-case golden set + 3 unanswerable queries: `hit@1=1.000`, `hit@3=1.000`, `MRR=1.000`, `oracle@1=0.880`, abstention 100%, p95 3.655–4.164 ms (local lexical; host-specific).
- Audited all 11 `content/policies/*.md` against code/schema: every material promise mapped in `COVERAGE-MATRIX.md` (ENFORCED / PARTIAL / DOC-ONLY / CONTRADICTED / UNVERIFIABLE) with file:line evidence. Key gaps: no return/refund/cancel/warranty/coupon/tracking models or routes; tiered `shipping-service` rules contradict flat checkout shipping and policy ETAs; `cookies.md` wrongly denies 30-min server chat history and omits `sg_vid`; `terms.md` has outdated demo-catalog/generated-art claims; COD amount bounds exist only in text; retention/backup claims are unverifiable.
- Wrote `BASELINE.md`, `COVERAGE-MATRIX.md`, `REFUND-DECISION-TABLE.md`, `OWNER-DECISIONS.md` (OD-1…OD-15), `RAG-INGESTION-CONTRACT.md`, `THREAT-MODEL.md`, `EVALUATION-PLAN.md`.
- Wrote 7 proposed-policy drafts under `docs/policy-drafts/` (all `approvalStatus: draft`, internal, not loaded by the policy index): catalog-provenance, auth-accounts, cart-checkout, payments-reconciliation, orders-shipping-returns, refunds-returns-inspection-warranty, support-admin-fraud-incident. Nothing was added to `content/policies/`.

## Checkpoint 2 — Focused implementation (completed)

- **Knowledge layer** `src/lib/ai/grade/knowledge.ts`: versioned metadata (`docId`, `version`, `audience`, `approvalStatus`, `owner`, `effectiveDate`, `sourceEvidence`, `citationUrl`), deterministic section chunking with overlap (≤1,400 chars) and SHA-256 content hashes, allowlist + approved/public/effective-date ACL filtering **before** scoring, lexical scoring with synonym/intent boosts, optional bounded local-Ollama semantic blend (≤8 candidates, 60s circuit breaker), top-k/steps/char budgets, version-conflict detection with fail-closed tie abstention, version-scoped cache keys, focused ≤280-char excerpts, citations with section anchors.
- **Policy frontmatter parsing** extended in `src/lib/policies/index.ts` (backwards compatible defaults; `searchPolicies`/`buildPolicyContext` kept intact for existing tests and pages).
- **Assistant policy answers** (`handlePolicy` in `src/lib/ai/assistant-service.ts`): now uses approved knowledge context, explicit abstention message when no section matches, versioned section citations in the reply and optional `AssistantPolicy` metadata (`src/lib/ai/types.ts`).
- **Hard scope gate** `src/lib/ai/grade/scope.ts` wired into `runGradeAgent` before retrieval/tools: deterministic classification of injections, disallowed internal/tool probes, off-topic (coding, trivia/news/weather, other retailers, web browsing, homework/advice, math), shopping in-scope; prompt-injection keeps existing safe `clarification` behavior; off-topic returns a fixed redirect with zero tool calls.
- **Honest escalation**: imperative cancel/return/exchange/refund requests hit `SUPPORT_ACTION_REPLY` (states nothing was changed, no workflow exists, points to support) with one approved policy citation, `intent: "policy"`, no tool calls, no mutations.
- **Deterministic refund protocol** `src/lib/ai/grade/refund-decision.ts`: pure `decideRefund` + `computeRefundBreakdown`, integer paise, hypothetical high-value threshold default `100_000` paise (₹1,000.00, labelled hypothetical/non-active), outcomes `eligible_for_review | needs_evidence | requires_human_approval | unsupported | ineligible`, reason codes, COD manual settlement, payment anomalies → human reconciliation, provider outages fail closed, restock never performed. No DB/payment wiring.
- **Grounded-claim validation** `src/lib/ai/grade/grounding.ts` + `validateGroundedReply` in `src/lib/ai/llm.ts`: validates currency, order numbers, percentages, durations, dates (timezone-independent), URLs/site paths and emails against grounded facts; any violation rejects the LLM rewrite (deterministic fallback preserved).
- **Hinglish policy recognition** in `src/lib/ai/query-parser.ts` (`kab`, `kitne din`, `milega`, `paisa`, `wapas`, `kaise`, etc. with existing policy-keyword requirement).
- **Grade system prompt** updated with approved-only policy retrieval, citation, abstention, untrusted-content, no-mutation and escalation rules. Six existing tools unchanged.
- **Tests added (70 tests / 4 files)**: `tests/grade-knowledge.test.ts`, `tests/refund-decision.test.ts`, `tests/grade-scope.test.ts`, `tests/grade-grounding.test.ts`.
- **Eval extended** (`src/lib/ai/grade/evaluation.ts`, `scripts/eval-grade.ts`): frozen `POLICY_EVAL_CASES` (25) + unanswerable set, baseline-vs-candidate policy report with gates, 3 new conversation/security families (8 cases total added → 15), `REFUND_EVAL_CASES` (20). Fixed along the way: version-duplicate merge key/hash disambiguation, section-part conflict false positive, timezone date normalization, trailing punctuation in path claims, CDN/candidate excerpt focus.

## Checkpoint 3 — Verification (completed)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | exit 0 |
| Typecheck | `pnpm typecheck` | exit 0 |
| Tests | `pnpm test` | exit 0 — **33 files, 325 tests passed** (29 existing files / 255 tests untouched + 4 new / 70) |
| Offline eval | `pnpm agent:eval` | exit 0 — catalog 1.000/1.000/1.000, conversation 15/15, refund table 20/20, policy gates PASS |
| Build | `pnpm build` | exit 0 |

Measured policy metrics on the audit host (final run):

| System | hit@1 | hit@3 | MRR | oracle@1 | abstention | p95 | mean |
| --- | --- | --- | --- | --- | --- | --- | --- |
| baseline `searchPolicies` | 1.000 | 1.000 | 1.000 | 0.880 | 100% (3/3) | 4.164 ms | 2.150 ms |
| candidate `knowledge-v1` | 1.000 | 1.000 | 1.000 | 1.000 | 100% (3/3) | 9.591 ms | 7.047 ms |

Candidate p95 observed 8.46–9.59 ms across repeated local runs; no SLA claim is made. No golden case fails; zero `REVIEW` lines on the final run. Existing `tests/policies.test.ts`, `tests/assistant.test.ts`, `tests/grade-agent.test.ts`, `tests/rag-eval.test.ts`, `tests/agent-e2e.test.ts`, auth/webhook/checkout/order suites all still pass unchanged.

## Files changed

Modified: `scripts/eval-grade.ts`, `src/lib/ai/assistant-service.ts`, `src/lib/ai/grade/agent.ts`, `src/lib/ai/grade/evaluation.ts`, `src/lib/ai/llm.ts`, `src/lib/ai/query-parser.ts`, `src/lib/ai/types.ts`, `src/lib/policies/index.ts`, `docs/ASSISTANT.md`, `docs/API.md`.

Added: `src/lib/ai/grade/{grounding,knowledge,refund-decision,scope}.ts`; `tests/{grade-grounding,grade-knowledge,grade-scope,refund-decision}.test.ts`; `docs/policy-audit/{BASELINE,COVERAGE-MATRIX,REFUND-DECISION-TABLE,OWNER-DECISIONS,RAG-INGESTION-CONTRACT,THREAT-MODEL,EVALUATION-PLAN,REPORT}.md`; `docs/policy-drafts/01-catalog-provenance.md` … `07-support-admin-fraud-incident.md`.

## Not done / explicitly not active

- No policy draft was published; `content/policies/` unchanged. No legal advice or invented law/thresholds/supplier/carrier data; every unenforced policy promise is flagged in `COVERAGE-MATRIX.md` and needs an owner decision in `OWNER-DECISIONS.md`.
- The refund protocol is **not active policy** and executes nothing; the hypothetical ₹1,000 threshold is a parameter (OD-1).
- `docs/ASSISTANT.md`/`docs/API.md` updated for the scope gate, honest escalation, approved-only policy RAG/citations/abstention, expanded grounded-claim checks and the additive optional citation metadata on `AssistantPolicy` (no breaking contract change); the full operational contract is in `docs/policy-audit/RAG-INGESTION-CONTRACT.md` and `THREAT-MODEL.md`.
- Live LLM/provider, database, payment sandbox, load/pen-test/accessibility tests were not run (out of scope/budget; no API calls).
- PR [#6](https://github.com/ReyanshDixit/shopGrade/pull/6) opened from `feat/grade-policy-rag-upgrade` and left open without merging (owner review required).

## Residual risks & next owner actions

1. Decide OD-1…OD-15 (especially tax/shipping contradictions OD-5/OD-7, cookies contradiction OD-10, COD bounds OD-4, support channel OD-11).
2. Keep `docs/policy-drafts/` out of `content/policies/` until approved + legal reviewed; add approved metadata when merging.
3. Any wiring of `decideRefund` into a real refund/cancel service needs a separate security + finance review (authz, idempotency, provider reconciliation, dual control, audit log).
4. Regex-based scope/claim checks are backstops, not proofs; keep golden/security tests frozen and extend them when capabilities change.
