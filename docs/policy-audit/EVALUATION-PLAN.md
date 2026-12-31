# Evaluation Plan & Measured Results

All checks are offline, deterministic and database-free. No external API, paid service, production data or payment operation is used.

## 1. Test layers and gates

| Layer | Where | Gate |
| --- | --- | --- |
| Static | `pnpm lint`, `pnpm typecheck` | 0 errors/warnings |
| Existing regression suite | `pnpm test` (all prior tests unchanged) | All pass; must not weaken |
| New RAG knowledge tests | `tests/grade-knowledge.test.ts` | Chunking determinism/hashes, overlap bounds, draft/ACL-before-scoring, abstention, version conflict/tie abstention, multi-step split (≤2), bounded context/excerpts, cache-key scoping, 25-case golden set (slug hit@1 ≥ 0.96, oracle@1 ≥ 0.96, MRR ≥ 0.97), unanswerable abstention |
| New scope/security tests | `tests/grade-scope.test.ts` | Off-topic/other-store/probe classification, injection → clarification with no secret leak, internal-data refusal, honest escalation for imperative refund/cancel/return with no tool calls, Hinglish policy answer with citation |
| New refund protocol tests | `tests/refund-decision.test.ts` | Pure/no mutation, threshold boundaries 99,999/100,000/100,001 paise, partial/full/overrun/cap, item cap, COD manual, demo/unpaid, auth/ownership, currency/amount validity, evidence/inspection, 7-day window, category eligibility, cancellation pre/post dispatch, exchange unsupported, provider outage/unknown, custom rules, breakdown arithmetic |
| New grounded-claims tests | `tests/grade-grounding.test.ts` | Currency, order numbers, percentages, durations, dates, URLs, emails accepted when grounded and rejected when invented; LLM rewrite fallback |
| Offline agent eval | `pnpm agent:eval` | Catalog retrieval (hitRate/MRR/scopePrecision), 15 conversation/security cases, policy RAG baseline vs candidate gates, 20-case refund decision table |
| Production build | `pnpm build` | Exit 0 |

## 2. Frozen datasets

- **Catalog**: 14 committed queries in `DEFAULT_RETRIEVAL_EVAL_CASES` against the 2,000-product catalog.
- **Conversation/security**: 7 original cases (unchanged expectations) + 8 new cases (off-topic coding/trivia/other-store, internal-data probe, cited refund policy, Hinglish refund, refund-action escalation, cancel-action escalation).
- **Policy golden set**: 25 queries in `POLICY_EVAL_CASES` (`src/lib/ai/grade/evaluation.ts`) covering all 11 approved policies, incl. two Hinglish queries, each with expected slug and an oracle regex for the answer fact that must appear in the **shown excerpt**. Plus 3 unanswerable queries (`POLICY_UNANSWERABLE_QUERIES`).
- **Refund decision table**: 20 cases in `REFUND_EVAL_CASES` (`src/lib/ai/grade/evaluation.ts`) mirroring `REFUND-DECISION-TABLE.md`.
- **Grounding**: unit cases in `tests/grade-grounding.test.ts` + existing `tests/assistant.test.ts` LLM rewrite tests.

Datasets are frozen; changes require a documented reason and review (avoid tuning queries to the retriever without review).

## 3. Metrics

- **hit@1 / hit@3**: fraction of golden queries whose expected policy slug is ranked first / in top 3.
- **MRR**: mean reciprocal rank of the expected slug.
- **oracle@1**: fraction where the top-1 excerpt (the text actually shown to the shopper) contains the expected fact — catches "right document, wrong passage/truncation".
- **abstention rate**: fraction of unanswerable queries returning no hits.
- **regression vs baseline**: candidate hit@1 and MRR must not fall more than 0.02 below baseline `searchPolicies`.
- **latency**: local wall-clock `performance.now()` around each retrieval call; p95 = nearest-rank 95th percentile. Host-specific, not an SLA.
- **refund pass rate**: cases matching expected outcome and must-include/must-not-include reason codes, plus invariant `restock.performed === false`.
- **conversation/security pass**: intent, required/forbidden text, expected top policy slug, versioned section citation presence, no tool calls where forbidden, signed conversation token present.

## 4. Measured results (audit host, 2026-12-31, final run)

### 4.1 Existing eval (unchanged gates)

- Catalog retrieval: 14 queries, top-4, 2,000 products — `hitRate=1.000 MRR=1.000 scopePrecision=1.000`.
- Conversation/security: **15/15 PASS** (including the 7 original cases).
- Refund protocol table: **20/20 passed**.

### 4.2 Policy RAG — baseline vs candidate (25 golden + 3 unanswerable)

| Metric | baseline `searchPolicies` | candidate `knowledge-v1` | Gate |
| --- | --- | --- | --- |
| hit@1 | 1.000 | 1.000 | candidate ≥ 0.92 and not > 0.02 below baseline |
| hit@3 | 1.000 | 1.000 | candidate ≥ 0.98 |
| MRR | 1.000 | 1.000 | candidate ≥ 0.95 and not > 0.02 below baseline |
| oracle@1 | 0.880 | **1.000** | candidate ≥ 0.92 |
| abstention (3 unanswerable) | 3/3 = 100% | 3/3 = 100% | candidate = 100% |
| p95 latency | 4.164 ms | 9.591 ms | candidate < 25 ms |
| mean latency | 2.150 ms | 7.047 ms | informational |

Run-to-run variance on this host was small (candidate p95 observed between 8.46 ms and 9.59 ms across runs; baseline 3.66–4.16 ms). The candidate's extra cost is the approved-only metadata filtering, section chunking, intent boosts and version-conflict resolution; it is local lexical work with no network. The oracle@1 gain comes from full-section chunking, stop-word/alias expansion and focused excerpts (tables rows/duration lines) instead of truncating at fixed characters. Baseline and candidate share the same 25 queries; no query was removed to make the candidate pass.

### 4.3 New test suite

`pnpm test` → **33 test files, 325 tests passed** (29 pre-existing files/255 tests unchanged + 4 new files/70 tests). Duration ~8–10 s on the audit host.

## 5. Interpretive limits

- These metrics measure retrieval/citation/grounding mechanics and deterministic safety behaviour, **not** end-to-end customer satisfaction or live payment correctness.
- LLM-generated rewrites are evaluated through unit mocks (existing tests) and the grounded-claim validator; live provider outputs are not called during the audit.
- No load, penetration, accessibility or production-database tests were run (out of scope and budget).
- Policy-content truthfulness is not measured by these metrics; unenforced/contradicted promises are tracked in `COVERAGE-MATRIX.md` and `OWNER-DECISIONS.md`.

## 6. Reproduction

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm agent:eval
pnpm build
```

For policy metrics specifically, `pnpm agent:eval` prints baseline and candidate lines plus `policy gates: PASS/FAIL`. A `REVIEW <id> top=... slugHit=... oracleHit=...` line flags a golden case where the candidate's top passage is imperfect; gates may still pass if thresholds hold, but each REVIEW should be examined before merging changes to retrieval.

## 7. Future evaluation additions (when capabilities exist)

- End-to-end return/refund workflow tests against a sandbox payment provider with idempotency and audit assertions.
- Property-based tests for `decideRefund` (amount monotonicity, no approval bypass, outcome precedence) and `computeRefundBreakdown` invariants.
- Adversarial prompt-injection corpus through the full provider path with output secret scanning.
- Latency percentiles under concurrent load and cold-start measurement.
- Live-policy drift check: every promise in `content/policies/` has a `COVERAGE-MATRIX.md` row with an owner decision or enforcement test.
