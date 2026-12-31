# Baseline — ShopGrade Grade Assistant

- **Repository**: `https://github.com/ReyanshDixit/shopGrade.git` (local: `/Users/apple/shopGrade`)
- **Branch**: `feat/grade-policy-rag-upgrade`, created from clean `main`
- **Base commit**: `f15887bc9421f9fda52bf321f95c1caa1814d3bf` (`Merge premium storefront redesign with 2000-product catalog`)
- **Audit date**: 2026-12-31
- **Environment**: macOS, Node v24.21.0, pnpm; local test/build only, no external API calls, no database writes, no payment/refund operations.

## Repository gate results on base commit

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | exit 0 (`eslint .`) |
| Typecheck | `pnpm typecheck` | exit 0 (`tsc --noEmit`) |
| Unit/integration tests | `pnpm test` | exit 0 — **29 files, 255 tests passed** (~7s) |
| Production build | `pnpm build` | exit 0 |
| Offline agent eval | `pnpm agent:eval` | exit 0 (catalog + conversation gates passed) |

### Baseline `pnpm agent:eval`

- Catalog retrieval: 14 queries, top-4, 2,000 products — `hitRate=1.000 MRR=1.000 scopePrecision=1.000`.
- Conversation/security eval: 7 deterministic cases passed (greetings, thanks, identity, two clarifications, prompt injection → `clarification`, no system-prompt/secret leak).

### Baseline policy retrieval (measured with the frozen 25-case golden set)

Measured by calling the original `searchPolicies` from `src/lib/policies/index.ts` (lexical, in-process; timings on this host only).

| Metric | Baseline (`searchPolicies`) | Candidate (knowledge v1) |
| --- | --- | --- |
| Cases | 25 | 25 |
| hit@1 (slug) | 1.000 | 1.000 |
| hit@3 (slug) | 1.000 | 1.000 |
| MRR | 1.000 | 1.000 |
| oracle@1 (answer fact present in shown excerpt) | 0.880 | 1.000 |
| Abstention on 3 unanswerable queries | 3/3 | 3/3 |
| p95 latency | 3.655 ms | 8.985 ms |
| mean latency | 2.228 ms | 6.454 ms |

Baseline latency numbers come from the same run as `pnpm agent:eval` on the audit host and are not production SLAs. No network, database, embedding model or payment provider was involved.

## What the baseline already had

- Deterministic Grade agent with 6 public tools (`search_products`, `get_product_details`, `place_demo_order`, `get_order_status`, `estimate_shipping`, `list_user_orders` — `src/lib/ai/grade/tools.ts:27`), signed conversation tokens with owner binding, 30-minute conversation history in Redis-compatible cache, rate limits on `place_demo_order`.
- Policy docs in `content/policies/*.md` loaded by `parsePolicyMarkdown` and retrieved by `searchPolicies`/`buildPolicyContext`; served publicly under `/policies/[slug]`.
- Grounding check in `src/lib/ai/llm.ts` validating only currency amounts (`₹…`) and `SG-…` order numbers in LLM rewrites.
- Deterministic policy/cart/checkout routing in `runGradeAgent` via `runAssistant`; order status/history handled by public-tool loop with private data kept out of chat-model requests.
- Provider-driven full refund handling on Stripe `charge.refunded` (`handleFullRefund`) with restock; no customer-facing return/refund/cancel workflow.

## Baseline gaps (evidence-collected; details in `COVERAGE-MATRIX.md`)

1. Policy frontmatter lacks version, audience, approval status, owner, effective date and source evidence; every file in `content/policies/` is auto-exposed and auto-retrievable.
2. `handlePolicy` returned text with no versioned section citation and no explicit abstention reason; policy output was not validated for claimed durations/percentages/dates/URLs.
3. No pre-retrieval scope gate: off-topic and internal-data probes were only handled by the system prompt and LLM-following behaviour, with a deterministic fallback when no LLM is configured.
4. No deterministic, auditable refund decision table; chat could not state refund eligibility and had no honest escalation path for imperative refund/return/cancel requests.
5. Multiple policy promises (return window, damages reporting, cancellation button, fee breakdowns, COD bounds, coupon/GST, warranty, tracking, retention) have no backend enforcement — see the coverage matrix.
6. Contradictions/outdated text: `cookies.md` "server stores no chat transcript" vs Redis conversation history; `cookies.md` omits `sg_vid`; `terms.md` calls the catalog a "demo fashion catalog (Men, Women, Boys and Girls)" while the live catalog has 2,000 products across 13 aisles; `shipping.md` flat-₹79/ETA claims differ from `DEFAULT_SHIPPING_RULES` and `TAX_RATE_BPS`/`money.ts`.

## Constraints honoured during the audit

- No edits to `platform/` or other repositories, no `.env` reads, no credential use, no production data, no real payment/refund calls.
- No new files were added to `content/policies/`; all proposed knowledge lives in `docs/policy-drafts/` with `approvalStatus: draft`, which the knowledge index never loads.
- Existing API/UI/commerce behaviour and the six existing Grade tools were preserved.
