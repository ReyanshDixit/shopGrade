---
docId: SG-DRAFT-CART-CHECKOUT
approvalStatus: draft
audience: internal
owner: pending-owner-assignment
version: draft-0.1
effectiveDate: pending-approval
sourceEvidence: docs/policy-audit/COVERAGE-MATRIX.md
---

# Draft 03 — Cart, checkout, pricing, tax and promotions

> **PROPOSED — NOT ACTIVE.** Draft only; not loaded by the policy index, not served at `/policies`, not a current promise until owner-approved and merged into `content/policies/`.

**Related:** OD-4, OD-5, OD-7; `COVERAGE-MATRIX.md` S1–S3, P1–P4.

## Current state (code evidence)

- Cart/checkout totals use `calculateTotals` (`src/lib/money.ts:4-5,59-81`):
  - subtotal = sum of unit price × quantity (INR minor units)
  - discount is hard-coded to 0 in cart display (`cart-service.ts:101`); no coupon/promotion model exists in `prisma/schema.prisma`
  - shipping = ₹79 flat (`SHIPPING_FLAT_MINOR`) when taxable subtotal is 1–₹998.99; free at ≥ ₹999 (`FREE_SHIPPING_THRESHOLD_MINOR = 99_900`)
  - tax = 18% (`TAX_RATE_BPS = 1_800`) of (subtotal − discount), added on top of subtotal
  - total = taxable subtotal + shipping + tax
- `shipping-service.ts` holds a different tiered shipping table (metro ₹49 + ₹15/item ETA 1–2 days; rest ₹79 + ₹20/item ETA 3–5; remote ₹129 + ₹30/item, free ≥ ₹1,999, ETA 5–8) used by the `estimate_shipping` Grade tool. Checkout does not call it.
- Checkout idempotency (`Idempotency-Key` header), atomic inventory reservation, webhook signature verification, RBAC and CSRF are existing safeguards and must be preserved.
- `terms.md` says prices are inclusive of applicable taxes; `payments.md` says tax is shown as a separate line; code adds 18% on top.

## Proposed decisions to resolve before publishing

1. **Tax wording (OD-7).** Decide one of:
   - (A) Prices are exclusive of GST; GST at the applicable rate is shown as a separate line and added at checkout. → Keep code, fix `terms.md` to remove "inclusive".
   - (B) Prices are inclusive of GST; show a tax breakdown inside the price. → Requires changing `calculateTotals`, cart/checkout UI, order totals and tests. Not a text-only change.
   Do not publish mixed wording. Do not claim "GST invoice with GSTIN" until an invoice generator exists; current text should say "order summary/receipt" unless an invoice feature is built.

2. **Shipping schedule (OD-5).** Choose one source of truth:
   - (A) Flat ₹79 below ₹999, free ≥ ₹999 everywhere (matches checkout and current `shipping.md`/`faq.md` table). Then change `estimate_shipping`/`shipping-service` to use the same quote logic, or remove tiered estimate use, and align ETA ranges.
   - (B) Tiered by zone (metro/rest/remote) with remote free threshold ₹1,999. Then change `calculateTotals`/checkout, order creation, tests and shipping policy text/ETAs to match `DEFAULT_SHIPPING_RULES`.
   Until decided, policy text and Grade quotes must not promise both; `estimate_shipping` output must be labelled an estimate if it differs from checkout.

3. **Promotions/coupons (OD-7).** Because no coupon model or discount input exists (discount is always 0), proposed draft text removes coupon/offer references from customer-facing promises, or states:

   > Coupon codes are not currently offered. Any future promotional code will show its conditions at checkout and will be applied to the order total before tax and shipping where the code is valid.

   Remove "promotional benefit clawback" from refund policy unless/until coupons exist and the refund calculation supports it.

4. **Cart persistence / guest carts.** Current cart is session/user-scoped with guest cart token cookie-based flow (per docs/API and `cart-service.ts`). Proposed wording describes: cart contents persist for the active session/cookie and signed-in account cart, prices/stock are revalidated at checkout, and items are reserved atomically only when the order is placed. No layaway or price-lock promise.

5. **Free-shipping threshold basis.** Code computes thresholds on subtotal **before tax** and ignores discounts (currently 0). Proposed wording says "on the item subtotal after any applied discount and before tax and delivery fees" only after discounts are real; otherwise "on the item subtotal before tax and delivery fees".

6. **Checkout confirmation.** State clearly that an order is confirmed only when payment succeeds (prepaid) or COD is accepted by the server; failed/abandoned payments release reserved stock; demo order placement in Grade is clearly a demo and does not ship or collect money.

## Backend gaps / follow-ups

- Coupon/promotion tables, validation, per-customer limits, refund clawback (only if product decides to offer coupons).
- Unify shipping quote source (`money.ts` vs `shipping-service.ts`) and add a regression test that checkout charge equals the shipping quote shown to the customer.
- Legal review for GST tax display, invoices and place-of-supply fields; add invoice model only if required.
- PIN-code serviceability validation at checkout if policy keeps "eligible PIN codes" claims.

## Approval checklist

- [ ] Owner decides OD-5/OD-7 options and records choice.
- [ ] Engineering implements the chosen pricing/shipping/coupon changes with tests.
- [ ] Legal reviews tax/invoice wording.
- [ ] Approved text merged into `content/policies/` with approved metadata; re-run `pnpm test`, `pnpm agent:eval`, `pnpm build`.
