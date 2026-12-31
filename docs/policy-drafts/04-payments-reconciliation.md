---
docId: SG-DRAFT-PAYMENTS-RECONCILIATION
approvalStatus: draft
audience: internal
owner: pending-owner-assignment
version: draft-0.1
effectiveDate: pending-approval
sourceEvidence: docs/policy-audit/COVERAGE-MATRIX.md
---

# Draft 04 — Payments, COD, refunds initiation and reconciliation

> **PROPOSED — NOT ACTIVE.** Draft only; not loaded by the policy index, not served at `/policies`, not a current promise until owner-approved and merged into `content/policies/`.

**Related:** OD-4, OD-7, OD-11; `COVERAGE-MATRIX.md` P1–P7; `REFUND-DECISION-TABLE.md`.

## Current state (code evidence)

- **Providers:** Stripe (`payments.md` cards via hosted checkout where configured) and Razorpay (UPI where configured); route/credential gating is environment config (`src/lib/env.ts`, `docs/API.md`). `assertPaymentMethodAvailable` (`checkout-service.ts:83-92`) only blocks COD when `PAYMENTS_COD_ENABLED === false`; it does not enforce ₹500–₹50,000 bounds, PIN eligibility or provider availability for COD.
- **COD:** policy claims ₹500–₹50,000 totals, eligible PIN codes, no COD fee, OTP handover, no fee on refused COD, refunds by UPI/bank transfer after collecting details securely. None of the amount bounds/PIN gating/refusal tracking/payout-details workflow exists in the repo.
- **Webhooks:** `webhook-service.ts` verifies provider signatures (`docs/SECURITY.md`, `tests/webhook.test.ts`) and classifies Stripe `charge.refunded` (full/partial flag) to `handleFullRefund` (`order-service.ts:339`). Only full refunds on a succeeded Stripe payment mark the order `REFUNDED` and restock all items. There is no outbound refund initiation, no Razorpay refund handling evidence, no reconciliation job for duplicate/late/failed payments or payment-without-order cases.
- **Security:** no card/CVV/UPI PIN fields in `Payment` model; idempotency keys and atomic inventory are existing safeguards; Grade must never ask for OTP/UPI PIN/CVV/card number.
- **Protocol:** `decideRefund` **(new)** routes duplicate/late/provider-failure reasons to `requires_human_approval` with `reconciliation_required`; COD to `cod_manual_settlement`; provider unavailable to human review; unknown state to fail-closed `payment_unverified`. It performs no provider call.

## Proposed policy changes (approved-only)

1. **Payment methods availability.** Replace absolute claims with "available methods are shown at checkout and depend on this deployment's configured providers; unavailable providers are not offered." Remove netbanking/UPI/wallet names that are not configured. Keep Stripe/Razorpay conditional wording ("when enabled on this deployment").

2. **COD rules.** Until backend bounds exist, either:
   - implement bounds and PIN-zone gating in `assertPaymentMethodAvailable` and an OTP/confirmation handover process, **or**
   - soften the public promise to: "Cash on Delivery may be offered on eligible PIN codes and order values at checkout; the checkout page shows whether COD is available for your order and address." Do not promise ₹500–₹50,000 or "no COD fee" until enforced.

3. **Refunds initiation and timelines.** The policy currently promises initiation in 1–2 business days, email on initiation, refund to original method, COD payout by UPI/bank transfer, and gateway-dependent settlement. None of initiation/email/COD payout is implemented. Proposed approved wording until implemented:

   > Refunds are processed only after a request has been approved through ShopGrade support or an authorised review workflow. We will tell you the approved amount and the original payment method or bank/UPI details we will use. Approved refunds are initiated through the payment provider where the order was prepaid; settlement time depends on your bank/card issuer. If money has not arrived after the period stated in your approval email, contact support with the order and payment reference.

   Once a server-side refund service exists (with idempotency, audit log, partial refunds, provider status handling), restore specific timelines after verification. Do not state "automatic reversal" for duplicate/failed payments unless a reconciliation job is live.

4. **COD refund data collection.** Keep the security promise (no OTP, UPI PIN, CVV or full card numbers) and remove "we will ask for UPI ID/account details over a secure support channel" until such a channel and storage (masked, access-controlled, audited) exist. Proposed: "If a COD refund is approved, support will share a secure method for collecting payout details; never send PINs, OTPs or card numbers."

5. **Failed/duplicate payments.** Add that these are reviewed by support/finance and, where verified, refunded through the provider; omit "automatically" and fixed "5–7 business days" until a reconciliation workflow is evidenced.

6. **Taxes and invoices.** Align with Draft 03 decision (inclusive vs exclusive). Do not promise GST invoice emails until an invoice generator exists; say "order receipt" otherwise.

7. **Security/reconciliation transparency.** Keep "we never store full card numbers, CVV or UPI PINs" only while confirmed by `Payment` schema and provider-hosted collection. Add: "Refunds, cancellations and changes to payment state are performed only by authorised server-side workflows; our chat assistant cannot initiate refunds or payments."

## Operations/owner decisions needed

- OD-4: approve COD amount limits, PIN eligibility, refusal handling, payout channel and data retention.
- OD-7: tax display and invoice requirements (GST).
- OD-11: monitored support channel (`support@shopgrade.example` today is a placeholder) and refund approval SLA.
- Finance: approve reconciliation policy for duplicate/late/failed payments and provider outage handling (use protocol outcomes `requires_human_approval`, `reconciliation_required`, `provider_unavailable`).
- Engineering: build refund request + provider initiation service with idempotency, partial refunds, audit events and webhook reconciliation before promising timelines. Update `REFUND_EVAL_CASES` and tests when rules become active.

## Approval checklist

- [ ] Owner/finance approve each proposed text change and record decisions in `OWNER-DECISIONS.md`.
- [ ] Security review of any new payout-detail collection/storage.
- [ ] Merge into `content/policies/payments.md`/`refund.md` only with approved metadata; re-run all gates.
