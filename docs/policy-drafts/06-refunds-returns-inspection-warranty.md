---
docId: SG-DRAFT-REFUNDS-RETURNS-INSPECTION-WARRANTY
approvalStatus: draft
audience: internal
owner: pending-owner-assignment
version: draft-0.1
effectiveDate: pending-approval
sourceEvidence: docs/policy-audit/COVERAGE-MATRIX.md
---

# Draft 06 — Refunds, returns, exchanges, inspection and warranty

> **PROPOSED — NOT ACTIVE.** Draft only; not loaded by the policy index, not served at `/policies`, not a current promise until owner-approved and merged into `content/policies/`. The deterministic protocol in `src/lib/ai/grade/refund-decision.ts` is decision-support only and executes nothing.

**Related:** OD-1, OD-2, OD-3, OD-12, OD-14; `COVERAGE-MATRIX.md` R2–R10; `REFUND-DECISION-TABLE.md`.

## Current state (code evidence)

- No models/routes for return requests, return authorisation, pickup, inspection, exchange/replacement, warranty claims or refund initiation (`prisma/schema.prisma`; `src/app/api/` has no returns/refunds routes). The only money-moving path is Stripe `charge.refunded` → `handleFullRefund` (full refund on succeeded Stripe payment → order `REFUNDED`, all items restocked).
- Policy text promises 7-day return/exchange window, 48-hour damage/wrong/missing reporting, pickup fee ₹99, original delivery fee ₹79 (below ₹999), self-ship reimbursement up to ₹150, no deductions for our-error returns, tax refunded with item price, refunds initiated in 1–2 business days, 5–7 business days settlement (up to 10), COD refunds via UPI/bank transfer, store credit not offered, replacement dispatched after inspection, inspection rejections returned at customer cost or held 14 days, 6-month limited warranty with 2–3 business-day claim review and inspection fee up to ₹299.
- Grade now refuses to execute refund/return/cancel/exchange requests and escalates with a citation to the relevant approved section; `decideRefund` outcomes never claim a completed refund or trigger restock.

## Proposed immediate (text-honesty) changes, while workflows are built

Replace definite operational promises with a review-based description until a real workflow exists. Suggested canonical wording:

> **How to request a return or refund.** Contact support with your order number, the affected item(s), the reason and photos where the item is damaged, defective, wrong or missing. Our support team will confirm whether the item is eligible and explain the next steps. Approval is not automatic and a request does not guarantee a refund. If a return is approved, we will tell you how to send the item back and when an inspection will happen. Refunds are issued only after approval (and inspection where required) through the original payment method for prepaid orders, or by a secure bank/UPI transfer for Cash on Delivery orders. We never ask for OTPs, UPI PINs, CVVs or card numbers.

Then, only after the owner approves each rule and the workflow exists, restore specific promises:

1. **Window and reporting (OD-2):** 7 calendar days from delivery; 48 hours for damaged/defective/wrong/missing with photos; late claims may be considered at support's discretion. If the owner chooses different windows, update policy text and the protocol defaults together (`rules.returnWindowDays`, `rules.issueReportWindowHours`).
2. **Eligibility list:** keep non-returnable categories (innerwear/swimwear/socks/bodysuits, opened beauty/personal care/fragrance, grocery/perishables, opened health/supplements, customised items, digital/gift cards, final-sale clearance) only if operations can actually inspect/enforce; protocol treats `returnable: false` as `ineligible` and `undefined` as human review rather than guessing.
3. **Fees (OD-3):** publish pickup fee ₹99, original delivery fee ₹79, promo clawback and self-ship reimbursement ₹150 only after finance approves and the refund calculation applies them from a versioned snapshot. Current `computeRefundBreakdown` takes these as explicit inputs; no fee is hard-coded as active policy.
4. **Exchanges/replacements:** state "exchanges are not currently self-service; contact support" until an exchange workflow exists. Do not promise free first size exchange or price-difference handling. Protocol returns `unsupported` for `size_exchange`.
5. **Timelines (OD-3):** do not promise 1–2 day initiation, 5–7 day settlement, 2-day inspection or 2–4 day pickup until measured operationally. Replace with "we will share the expected timeline when your request is approved; bank/payment-provider settlement times vary." Keep the 10-business-day follow-up contact instruction only as a support escalation path, not a guaranteed resolution time.
6. **Our-error returns:** keep the customer-friendly promise (no pickup/delivery deductions; tax refunded with item price; shipping refunded on full-order return) as the intended rule, but acknowledge refunds still require the manual workflow above until built.
7. **Failed/duplicate payments:** route to support/finance; remove "automatically" until reconciliation automation exists (see Draft 04).
8. **Refused COD parcels:** no payment collected, no refund due; repeated refusals may limit future COD availability (manual review; no automated enforcement).
9. **Warranty (OD-12):** until a warranty claim workflow exists, use: "Many electronics, appliances, furniture and lifestyle products are advertised by their brands with a limited warranty; the applicable warranty is the one stated on the product page, packaging or brand documentation. To report an item that is dead on arrival or visibly defective, contact support within 48 hours of delivery with photos. Warranty claims are reviewed manually; inspection fees or pick-up arrangements are told to you before you incur them." Do not state a blanket 6-month ShopGrade warranty, 2–3 day review or ₹299 fee as active unless the owner and brands honor it.

## Protocol alignment (already implemented as pure library; not active)

- Outcomes: `eligible_for_review`, `needs_evidence`, `requires_human_approval`, `unsupported`, `ineligible` with explicit reason codes; never moves money; restock only flagged as `required: true, timing: "after_inspection", performed: false`.
- Hypothetical high-value threshold `100_000` paise (₹1,000.00) with ADMIN approver default; disabled when `applyHighValueApprovalRule: false`. Owner decision OD-1 must approve any real threshold and approver role before a workflow uses it.
- COD returns → `requires_human_approval` (`cod_manual_settlement`); duplicate/late/provider failures → human reconciliation; provider unavailable → human review; provider unknown → fail closed; outside window / non-returnable / inspection failed → `ineligible`; missing evidence → `needs_evidence`.
- Tests: `tests/refund-decision.test.ts`, `REFUND_EVAL_CASES` (20/20 in `pnpm agent:eval`).

## Backend work required before publishing stronger promises

- Schema/API/workflow for return requests, evidence uploads, pickup scheduling, inspection decisions, exchange/replacement, warranty claims, refund initiation (partial/full), COD payout details (secure collection, masked storage), audit log and notifications.
- Payment-provider integration for refunds with idempotency, provider status reconciliation, webhook mapping, failure handling and dual control above threshold.
- Admin UI/RBAC for agents vs approvers; customer-visible status timeline; email templates.
- If any of these are built, wire the deterministic protocol as one pre-check inside the authorised service (never as the sole authority), update `REFUND_EVAL_CASES`, `COVERAGE-MATRIX.md` and this draft before restoring specific timelines/fees in `content/policies/`.

## Approval checklist

- [ ] Owner decides OD-1/OD-2/OD-3/OD-12 and legal reviews (OD-15).
- [ ] Operations confirms pickup/inspection/warranty capability, including the ₹299 inspection fee and brand warranty handling.
- [ ] Only then merge approved text into `content/policies/returns.md`, `refund.md`, `warranty.md` with approved metadata; re-run all gates.
