# Refund Decision Protocol (`refund-protocol-v1`)

**Implementation:** `src/lib/ai/grade/refund-decision.ts` (pure, deterministic, no I/O)
**Status:** contract + decision-support library only — **not active refund policy** and **not wired to any payment, database or customer workflow**.
**Tests:** `tests/refund-decision.test.ts`; frozen table cases in `REFUND_EVAL_CASES` (`src/lib/ai/grade/evaluation.ts`) run by `pnpm agent:eval` (20/20 pass).

## 1. Why this exists

Today ShopGrade has only one money-moving path: the Stripe `charge.refunded` webhook leads to `handleFullRefund` (`src/lib/services/order-service.ts:339`), which marks an order `REFUNDED` and restocks items. There is no customer refund/return/cancel workflow and no auditable rule set for deciding whether a refund request should even be reviewed. Grade must never invent eligibility, claim a refund is approved, or trigger a change. This protocol gives a future authorised server workflow one deterministic table to implement against, and gives Grade (and tests) a vocabulary for honest answers: "this is a review state, not a completed refund".

## 2. Non-negotiable invariants

1. **Pure function** — `decideRefund(input)` and `computeRefundBreakdown(input)` read only their arguments; no DB, network, clock (`Date.now()` is never used; `now` is an explicit input), randomness or env access.
2. **No money moves and no restock happens** — every result sets `restock.performed: false`. `eligible_for_review` means "passes pre-checks for a human-authorised workflow", never "refunded".
3. **Fail closed** — missing auth, ownership mismatch, unknown payment state, unsupported rail, unknown category returnability, provider outage or a version conflict never yields `eligible_for_review`.
4. **Integer paise only** — all amounts are non-negative integer minor units in INR; invalid amounts, negative values, floats or non-INR currencies are `ineligible` (`invalid_amount`, `unsupported_currency`).
5. **Never exceed what was paid** — requested amount cannot exceed `paidTotalMinor − previouslyRefundedMinor` and cannot exceed `maxEligibleItemMinor` when supplied.
6. **Policy numbers are parameters, not hidden defaults** — the ₹1,000 threshold, 7-day return window, 48-hour issue window and all fee amounts are explicit inputs (`rules`, `pickupFeeMinor`, etc.). Defaults exist only to make the contract callable; they are marked provisional pending owner decisions (OD-1 to OD-4).
7. **No LLM involvement** — a model may explain an already-computed `RefundDecision`; it must never compute or override one.

## 3. Inputs

| Group | Field | Meaning |
| --- | --- | --- |
| `actor` | `authenticated`, `userId` | Caller identity from server session (never from chat text). |
| `order` | `id`, `ownerUserId`, `status` (`PENDING/PAYMENT_PENDING/PAID/PROCESSING/SHIPPED/DELIVERED/CANCELLED/REFUNDED/DEMO_PLACED`), `paymentRail` (`stripe/razorpay/cod/none/unknown`), `paymentStatus` (`captured/pending/failed/refunded/partial/none/unknown`), `currency`, `paidTotalMinor`, `previouslyRefundedMinor`, `deliveredAt?`, `dispatchedAt?`, `now` | Server-side order/payment snapshot. `now` is injected for determinism. |
| `request` | `reason` (see §4), `requestedAmountMinor`, `currency`, `maxEligibleItemMinor?` | What the customer is asking for. `maxEligibleItemMinor` bounds line-item value when supplied. |
| `item` | `category`, `returnable?`, `evidenceProvided`, `inspectionStatus` (`not_required/pending/passed/failed`), `approvalState?` (`not_required/pending/approved/rejected`) | Per-item facts. `returnable: undefined` means "category eligibility unknown" and fails closed to human review. |
| `providerStatus?` | `ok/unavailable/unknown` | Payment provider reachability snapshot. Unavailable → human review; unknown → fail closed. |
| `rules?` | `highValueThresholdMinor` (default **100,000 paise = ₹1,000.00**), `highValueApproverRoles` (default `["ADMIN"]`), `returnWindowDays` (default 7), `issueReportWindowHours` (default 48), `applyHighValueApprovalRule` (default true) | Hypothetical/provisional parameters. |

## 4. Reason codes

`cancellation_before_dispatch`, `damaged`, `defective`, `wrong_item`, `missing_item`, `change_of_mind`, `size_exchange`, `late_payment`, `duplicate_payment`, `provider_failure`, `other`.

## 5. Outcome precedence

**`ineligible` > `unsupported` > `needs_evidence` > `requires_human_approval` > `eligible_for_review`.**

- `ineligible` — a hard rule fails (auth/ownership, invalid amount, uncaptured payment, already refunded, overrun, not delivered, outside window, non-returnable category, inspection failed, dispatched-before-cancel, approval rejected, provider state unknown).
- `unsupported` — no workflow exists (demo/no payment collected, COD cancellation with nothing paid, size exchange, anything the current system cannot execute).
- `needs_evidence` — reviewable only after photos/evidence are supplied (damaged/defective/wrong/missing with `evidenceProvided: false`).
- `requires_human_approval` — passes automated pre-checks but needs a trained human (over threshold, late issue report, unknown category eligibility, COD manual settlement, duplicate/late/provider-failure reconciliation, provider unavailable, `other`).
- `eligible_for_review` — all pre-checks pass; may proceed to an authorised review workflow. **Not a completed refund.**

`approval.required` is true when human approval is needed and not already satisfied by a trusted `approvalState: "approved"`. `approvalState: "rejected"` forces `ineligible` (`approval_rejected`). `approval.hypotheticalRule` is always `true`; the note states the threshold is not active shop policy.

## 6. Decision table (summary; see code for exact ordering)

| # | Condition | Outcome / reason codes |
| --- | --- | --- |
| 1 | `actor.authenticated` false or no `userId` | `ineligible` — `authentication_required` |
| 2 | `ownerUserId` missing or ≠ actor | `ineligible` — `order_not_owned` |
| 3 | Currency ≠ INR | `ineligible` — `unsupported_currency` |
| 4 | Non-integer/negative/zero requested amount, negative paid/refunded, or `previouslyRefunded > paidTotal` | `ineligible` — `invalid_amount` |
| 5 | `DEMO_PLACED`, rail `none`, paymentStatus `none`, COD with nothing captured, or paid total 0 | `unsupported` — `no_payment_collected` (unless captured payment > 0) |
| 6 | Reason is `late_payment`/`duplicate_payment`/`provider_failure` and status `captured`/`partial` | `requires_human_approval` — `reconciliation_required`, condition `finance_reconciliation` |
| 7 | Payment status `refunded`, or remaining refundable is 0 | `ineligible` — `already_refunded` |
| 8 | Payment status `failed` | `ineligible` — `payment_not_captured` |
| 9 | Payment status `pending` or `unknown` | `ineligible` — `payment_unverified` |
| 10 | Requested > remaining (`paid − previouslyRefunded`) | `ineligible` — `exceeds_remaining_refundable` |
| 11 | Requested > `maxEligibleItemMinor` | `ineligible` — `exceeds_item_value` |
| 12 | `cancellation_before_dispatch` and status `SHIPPED`/`DELIVERED`/`REFUNDED` | `ineligible` — `already_dispatched` |
| 13 | `cancellation_before_dispatch`, COD, nothing captured | `unsupported` — `no_payment_collected` |
| 14 | `cancellation_before_dispatch` otherwise | `eligible_for_review`; condition `cancellation_authorised_before_dispatch` |
| 15 | Damaged/defective/wrong/missing and not delivered | `ineligible` — `not_delivered` |
| 16 | Same, delivery timestamp missing | `ineligible` — `payment_unverified` |
| 17 | Same, > 48h since delivery | `requires_human_approval` — `late_issue_report` (discretionary, not auto-refused) |
| 18 | Same, evidence missing | `needs_evidence` — `evidence_required` |
| 19 | Same, inspection failed / pending | `ineligible` — `inspection_failed` / condition `warehouse_inspection_required` |
| 20 | Same, otherwise | reviewable; restock required after inspection when not failed |
| 21 | `change_of_mind`, not delivered / no delivery timestamp | `ineligible` — `not_delivered` / `payment_unverified` |
| 22 | `change_of_mind`, > 7 days since delivery | `ineligible` — `outside_return_window` |
| 23 | `change_of_mind`, returnability unknown | `requires_human_approval` — `category_eligibility_unverified` |
| 24 | `change_of_mind`, non-returnable | `ineligible` — `non_returnable_category` |
| 25 | `change_of_mind`, inspection failed / pending | `ineligible` — `inspection_failed` / condition `warehouse_inspection_required` |
| 26 | `change_of_mind`, otherwise | reviewable + `change_of_mind_deductions_apply` (fees supplied per approved snapshot) |
| 27 | `size_exchange` | `unsupported` — `exchange_workflow_not_supported` |
| 28 | `other` | `requires_human_approval` — `reconciliation_required`, condition `manual_review` |
| 29 | Captured COD, reviewable | `requires_human_approval` — `cod_manual_settlement`, condition `cod_payout_details_via_secure_support` |
| 30 | `providerStatus: "unavailable"` | `requires_human_approval` — `provider_unavailable`, condition `retry_only_after_idempotent_reconciliation` |
| 31 | `providerStatus: "unknown"` | `ineligible` — `payment_unverified` |
| 32 | Requested > threshold (when rule enabled) | `requires_human_approval` — `amount_above_threshold`; adds `approval_required` unless already approved |
| 33 | `approvalState: "rejected"` when approval was needed | `ineligible` — `approval_rejected` |

## 7. Threshold boundary examples (hypothetical, paise)

| Requested amount | Human approval required? | Outcome (change-of-mind, other checks pass) |
| --- | --- | --- |
| `99_999` (₹999.99) | No | `eligible_for_review` |
| `100_000` (₹1,000.00) | No | `eligible_for_review` |
| `100_001` (₹1,000.01) | Yes (ADMIN by default) | `requires_human_approval` (`amount_above_threshold`, `approval_required`) |

The threshold applies to `request.requestedAmountMinor`, not to the order total. It is disabled by passing `rules.applyHighValueApprovalRule: false`; until the owner approves a threshold (OD-1) this remains a protocol parameter only.

## 8. Amount arithmetic — `computeRefundBreakdown`

```
remainingBefore   = max(0, paidTotalMinor − previouslyRefundedMinor)
shippingRefund    = shippingPaidMinor   if fullOrderReturn or shippingRefundable, else 0
deductions        = pickupFeeMinor + deliveryFeeDeductionMinor + promoClawbackMinor
computedRefund    = max(0, itemPaidMinor + taxPaidMinor + shippingRefund − deductions)
cappedRefund      = min(computedRefund, remainingBefore)
capped            = cappedRefund ≠ computedRefund
```

- Every component is supplied by the caller from an approved order/policy snapshot; the function invents no rates.
- Partial returns never include shipping unless `shippingRefundable` is explicitly true (our-error cases); full-order returns include it.
- Negative or non-finite components are treated as 0.
- Note on the result: deductions are not active policy until approved and enforced server-side. No refund is initiated.

## 9. Worked scenarios

| Scenario | Key inputs | Result |
| --- | --- | --- |
| Partial refund after prior refund | paid 200,000; previouslyRefunded 150,000; requested 50,000; damaged; inspection passed | `eligible_for_review`; remaining after = 0 |
| Overrun | same but requested 50,001 | `ineligible` (`exceeds_remaining_refundable`) |
| COD damaged return | rail COD, status captured, paid 50,000 | `requires_human_approval` (`cod_manual_settlement`) |
| Duplicate payment | reason `duplicate_payment`, captured | `requires_human_approval` (`reconciliation_required`) — never auto-reversed |
| Cross-account attempt | actor user-2, owner user-1 | `ineligible` (`order_not_owned`, `authentication_required` not raised) |
| Demo order | `DEMO_PLACED`, rail none, paid 0 | `unsupported` (`no_payment_collected`), restock not required |
| Missing evidence | damaged, `evidenceProvided: false`, inspection pending | `needs_evidence` (`evidence_required`, `inspection_required`) |
| Outside return window | change of mind, delivered 8 days ago | `ineligible` (`outside_return_window`) |
| Non-returnable | change of mind, returnable false | `ineligible` (`non_returnable_category`) |
| Unknown category | change of mind, returnable undefined | `requires_human_approval` (`category_eligibility_unverified`) |
| Provider outage | `providerStatus: "unavailable"` | `requires_human_approval` (`provider_unavailable`) |
| Provider unknown | `providerStatus: "unknown"` | `ineligible` (`payment_unverified`) |
| Exchange request | reason `size_exchange` | `unsupported` (`exchange_workflow_not_supported`) |

## 10. Out of scope for v1 (deliberately not built)

- Persistence, API route, admin UI, refund execution or payment-gateway calls.
- Real fee/threshold values as active policy (owner must approve first).
- Warranty claims, exchanges/replacements, coupon clawback calculation, tax proration beyond supplied components.
- Multi-currency, partial-quantity line allocations, shipping tax rules.
- Fraud scoring; `other` and payment anomalies are routed to humans, not scored.

## 11. Change control

Any change to outcome precedence, reason codes or the threshold default requires updating this document, `tests/refund-decision.test.ts`, `REFUND_EVAL_CASES` and owner sign-off recorded in `OWNER-DECISIONS.md`.
