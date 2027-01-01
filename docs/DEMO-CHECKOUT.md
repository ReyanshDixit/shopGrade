# Demo checkout and order tracking

ShopGrade defaults to the safe simulated payment mode. The existing checkout and catalog/database remain the real application, but they do not charge money or arrange shipments while demo mode is active.

- Copy `.env.example` (or run `pnpm dev:all`). Leave `PAYMENTS_DEMO_MODE=true` or unset; only the `demo` payment method is accepted on the server, independently of UI controls. Demo payment is restricted to `DEMO` catalog products so supplier inventory cannot be consumed at no charge.
- Sign in with an existing demo account or register a test account. Google sign-in activates only when both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set by the operator; no credentials are included in source.
- Add an in-stock item, enter synthetic delivery details, choose Demo payment and submit. The cart, inventory reservation, order, one zero-charge payment receipt and checkout idempotency record finalize together.
- The order is stored as `DEMO_PLACED`, not `PAID`; the receipt provider is `demo`, recorded amount is zero, and `paidAt` is null. No provider session, payment webhook, paid email or fulfillment event is fabricated.
- Confirmation and account history state that no shipment will be made. A stored date range from configured local shipping rules is a simulated estimate only. If no valid range exists, the UI states that instead of inventing one.
- Signed-in order history and streams are server-scoped to the authenticated account. A guest can access only the confirmation of a guest order via its opaque token; chat/account order lookup cannot read guest orders unless an approved ownership flow exists.
- `PAYMENTS_DEMO_MODE=false` explicitly selects the existing external card/UPI/COD path; it is not needed for the showcase and requires separately configured services. Real payment and Cash on Delivery are restricted to `SUPPLIER` products, never demo fixtures; mixed-source carts are rejected. The catalog source is checked before the checkout claim and again inside the cart transaction after locking product rows in deterministic ID order. Admin edits acquire the product lock before variant locks. The historical Stripe integration script `pnpm e2e` should only be run against a deliberately provisioned test provider with that flag false. Never enable live mode or use payment credentials to test this demo.

## Verification

`pnpm test` exercises method rejection, payment receipt isolation, atomic checkout orchestration, order scoping, and stored estimate validation. The repository CI also runs `SHOPGRADE_DEMO_E2E=1 pnpm exec tsx scripts/demo-checkout-smoke.ts` against its disposable seeded PostgreSQL environment, checking the HTTP register/login/cart/checkout/confirmation/orders/stream path and actual persisted receipt, stock and idempotency state. The script refuses non-loopback application/database hosts, external payment mode, or an email provider key; it creates synthetic fixture accounts and an order, so run it only against a disposable local database.

This is not a production payment or fulfillment qualification.
