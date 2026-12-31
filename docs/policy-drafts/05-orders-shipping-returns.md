---
docId: SG-DRAFT-ORDERS-SHIPPING-RETURNS
approvalStatus: draft
audience: internal
owner: pending-owner-assignment
version: draft-0.1
effectiveDate: pending-approval
sourceEvidence: docs/policy-audit/COVERAGE-MATRIX.md
---

# Draft 05 — Orders, cancellation, shipping, delivery and tracking

> **PROPOSED — NOT ACTIVE.** Draft only; not loaded by the policy index, not served at `/policies`, not a current promise until owner-approved and merged into `content/policies/`.

**Related:** OD-5, OD-6, OD-11; `COVERAGE-MATRIX.md` R1, S1–S6.

## Current state (code evidence)

- **Customer cancellation:** no customer-facing cancel route/button/API. `src/app/api/orders/**` has list/create/confirmation/stream only; admin status updates accept `PROCESSING`, `SHIPPED`, `DELIVERED` (`schemas.ts:173-175`) — not `CANCELLED`. Internal `cancelUnpaidOrder` exists for expiring unpaid orders/reservations (`order-service.ts:18,220,441`). Policy text promises a Cancel button in account → orders and free immediate cancellation before courier handover.
- **Shipping fees:** checkout uses flat ₹79 below ₹999 / free ≥ ₹999 (`money.ts`), matching `shipping.md`/`faq.md`. `shipping-service.ts` uses different tiered rates (₹49+₹15 metro, ₹79+₹20 rest, ₹129+₹30 remote, remote free ≥ ₹1,999) for `estimate_shipping`. Remote free threshold mismatch and estimate/charge mismatch are live contradictions.
- **ETAs:** policy says metro 2–4, other 4–7, remote 7–10 business days and dispatch within 24–48 business hours; `DEFAULT_SHIPPING_RULES` says 1–2, 3–5, 5–8 days. No dispatch-SLA job exists.
- **Tracking / delivery attempts / split shipments:** no courier integration, no tracking number fields, no attempt tracking, no split-shipment model. Admin can only update order status; policy claims tracking numbers are emailed on `SHIPPED` and delivery attempts are made.
- **Refused COD / interception:** no tracking or interception workflow; policy's 24-hour interception request and refused-parcel fees are manual-support promises.
- **Demo note:** `shipping.md` still contains a "Demo storefront note" section.

## Proposed changes

1. **Cancellation (OD-6).** Until a customer cancel endpoint exists, replace the "Cancel from Your account → Orders" instruction with:

   > To request cancellation, contact support as soon as possible with your order number. We can only cancel an order if it has not yet been handed to the courier. Once an order is marked SHIPPED, cancellation is no longer possible; you may refuse a Cash on Delivery parcel at delivery. If cancellation is confirmed before dispatch, any prepaid amount is refunded through the original payment method. Our chat assistant cannot cancel orders.

   Remove the "cancel button"/"Partial cancellation" wording unless/until partial-item cancellation is built. If the owner chooses to build the endpoint, keep the richer text only after tests prove: ownership check, unpaid/pre-dispatch guard, idempotency, payment authorisation void/cancel (Stripe/Razorpay), inventory release, notification and audit event.

2. **One shipping schedule (OD-5).** Pick either flat ₹79/free ≥ ₹999 (then make `estimateShippingForProduct` use `calculateTotals`-equivalent shipping and retire tiered rates from customer-facing use) or tiered zone rates (then change checkout/money/tests). Publish one table only. Label estimates: "Delivery windows are estimates, not guaranteed dates; they start after dispatch, not after order placement."

   Align dispatch time claim with operational reality: if no dispatch SLA/automation exists, say "Orders are usually prepared for dispatch within 1–2 business days, but this is not guaranteed."

3. **Tracking and delivery attempts.** Replace definite claims with:

   > Where the courier provides tracking, we email the tracking reference when the order is marked SHIPPED and show the latest status in Your account → Orders. Delivery partners typically make up to two attempts on business days; failed parcels may be returned to our warehouse. Split shipments may arrive separately; you will not be charged delivery fees twice for split shipments.

   Only say "we email tracking details" if the order-status transition actually triggers an email with a tracking number. If no courier integration exists, say tracking is not currently available online and customers should contact support.

4. **Delivery issue reporting.** Keep the 48-hour damaged/missing report windows only as a policy expectation (manual support), state that claims are reviewed by support and are not automatically approved, and do not claim a refund is guaranteed. Include that the customer should not accept visibly damaged parcels and should photograph packaging/contents if accepted.

5. **Remove the "Demo storefront note"** from `shipping.md` or rewrite to reflect that ShopGrade is a demonstration storefront with real catalog data and that shipping/fulfilment are demonstration processes, per owner's positioning (coordinate with Draft 01).

6. **Assistant capability statement.** Add to `shipping.md`/`faq.md` (or rely on consistent draft wording): "Our chat assistant can explain these policies, estimate shipping where configured, and show the status of your own orders if you are signed in; it cannot cancel, edit, reroute or refund an order."

## Backend gaps / follow-ups

- Customer cancellation endpoint (auth/ownership, pre-dispatch guard, idempotent payments void/cancel, inventory release, emails, audit).
- Unify shipping quote source + tests; decide remote free threshold.
- Courier/tracking integration or honest "not available" wording; dispatch notification job.
- Serviceability/PIN validation at checkout if policy mentions eligible PINs.
- Decide whether admin status update should allow more transitions (e.g., CANCELLED with refund handling) under RBAC + audit; currently only three target statuses.

## Approval checklist

- [ ] Owner decides OD-5 and OD-6; operations confirms dispatch/fulfilment reality.
- [ ] Merge approved text into `content/policies/shipping.md`, `cancellation.md`, `faq.md` with metadata; re-run `pnpm test`, `pnpm agent:eval`.
