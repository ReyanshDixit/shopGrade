# Policy-to-Backend Coverage Matrix

Audit of every material promise in the 11 public documents in `content/policies/` against code, API routes and the Prisma schema at base commit `f15887b`. Line numbers are from the base commit except where marked **(new)** for files added on `feat/grade-policy-rag-upgrade`.

**Status legend**

- **ENFORCED** — behaviour exists in server code and matches the promise.
- **PARTIAL** — some server behaviour exists but a material part of the promise is missing, differs, or is only a tool/manual path.
- **DOC-ONLY** — promise exists only in policy text; no backend model, API, service or workflow enforces it.
- **CONTRADICTED** — policy text conflicts with code, schema, or another policy document.
- **UNVERIFIABLE** — an operational/legal process claim that cannot be verified from this repository (needs owner/ops evidence).

> Grade now answers policy questions only from these approved sections (`src/lib/ai/grade/knowledge.ts` **(new)**) and must not present DOC-ONLY or CONTRADICTED promises as enforced capabilities. Nothing in this matrix changes the live storefront behaviour.

## 1. Orders, cancellation, returns and refunds

| # | Policy promise (source) | Backend evidence | Status | Notes / interim behaviour |
| --- | --- | --- | --- | --- |
| R1 | Cancel from **Your account → Orders** before dispatch, free and immediate (`cancellation.md:19-31`) | `src/app/api/orders/**` has only list/create/confirmation/stream routes; no customer cancel route; order cancel functions are internal/admin — `src/lib/services/order-service.ts:220,257,441`; admin status route accepts only `PROCESSING, SHIPPED, DELIVERED` (`src/lib/validation/schemas.ts:173-175`) | **DOC-ONLY / CONTRADICTED** | The "Cancel order" button/API does not exist for customers. Grade replies honestly that it cannot cancel or execute changes and escalates **(new** `SUPPORT_ACTION_REPLY` in `src/lib/ai/grade/scope.ts`).
| R2 | 7-day return/exchange window; requests raised in account or by email (`returns.md:18-20`) | No `Return`, `ReturnItem`, `Exchange` or `RefundRequest` model in `prisma/schema.prisma` (only Order/OrderItem/Payment/OrderEvent/InventoryReservation/WebhookEvent; see lines 286-380); no returns API | **DOC-ONLY** | Modelled as a parameterised input (default 7 days) in the pure protocol `decideRefund` **(new)**; not enforced anywhere in production paths.
| R3 | Report damaged/defective/wrong/missing within 48h with photos; late-claim discretion (`returns.md:20`, `returns.md:76`, `refund.md:22`) | No incident/claim model or upload workflow for claims | **DOC-ONLY** | Protocol outcome `needs_evidence` / `late_issue_report` **(new)**; only a decision-support contract, never executed.
| R4 | Return flow: approval, reverse pickup 2–4 days, warehouse inspection 2 days, refund initiated 1–2 days (`returns.md:52-58`, `refund.md:43-55`) | No pickup, inspection, return-authorisation or refund-request workflow; only provider-driven full refund on Stripe `charge.refunded` maps to `handleFullRefund` (`src/lib/services/order-service.ts:339`; `src/lib/services/webhook-service.ts:82-89,296`) | **DOC-ONLY** (except provider webhook) | `handleFullRefund` marks order `REFUNDED` only when the gateway reports a full refund for a succeeded Stripe payment and restocks all items. No partial refunds, no refund initiation.
| R5 | Refund deductions: ₹99 pickup fee, ₹79 original delivery fee, promotional clawback; tax refunded (`refund.md:31-41`) | No deduction logic anywhere; `computeRefundBreakdown` **(new)** only takes caller-supplied fee amounts and caps at paid/remaining | **DOC-ONLY** | Fee values in policy are not approved code constants. Draft/owner decision OD-3.
| R6 | Refund timelines 1–2 business days initiation + 5–7 business days to reach; up to 10 days; email on initiation (`refund.md:43-65`) | No refund initiation job, no email on refund initiation, no customer refund status endpoint beyond order status | **DOC-ONLY** | Protocol reasons `requires_human_approval`/`eligible_for_review` are review states only; `restock.performed` is always `false` **(new)**.
| R7 | COD refunds by UPI/bank transfer after collecting details via secure support; no store credit (`refund.md:57-61`, `returns.md:66`) | No COD payout workflow, no secure payment-details channel, no UPI-ID storage model | **DOC-ONLY** | Protocol routes COD to `requires_human_approval` with `cod_manual_settlement` **(new)**.
| R8 | Failed/duplicate payment excess reversed automatically (`refund.md:21`, `refund.md:52`) | Webhook handlers for Stripe/Razorpay exist (`src/lib/services/webhook-service.ts`), but no automatic duplicate/late-payment reversal or reconciliation job | **DOC-ONLY** | Protocol marks duplicate/late/provider-failure reasons `reconciliation_required` + human approval, never auto-approved **(new)**.
| R9 | Exchange/replacement workflow; first apparel size exchange free (`returns.md:44-50`, `returns.md:65`) | No exchange/replacement model or API | **DOC-ONLY** | Protocol returns `unsupported` (`exchange_workflow_not_supported`).
| R10 | Warranty: 6-month limited warranty, claim review 2–3 business days, inspection fee up to ₹299, pickup for first claim (`warranty.md:18-47`) | No warranty/claim model or service | **DOC-ONLY** | Not modelled in the refund protocol (separate workflow not present).
| R11 | Refused COD parcels: no fee, no payment; repeated refusals may limit COD (`cancellation.md:25`, `shipping.md:50`) | No COD refusal tracking or restriction logic | **DOC-ONLY** | — |

## 2. Shipping and delivery

| # | Policy promise (source) | Backend evidence | Status | Notes |
| --- | --- | --- | --- | --- |
| S1 | Free delivery ≥ ₹999 after discounts; flat ₹79 below ₹999 (`shipping.md:24-30`, `faq.md:46`) | `calculateTotals` in `src/lib/money.ts:4-5,59-81` applies `FREE_SHIPPING_THRESHOLD_MINOR = 99_900` and `SHIPPING_FLAT_MINOR = 7_900`; cart/checkout use it (`src/lib/services/cart-service.ts:147-164`) | **ENFORCED for checkout** | Discounts are never applied (cart sets `discountMinor: 0`, cart-service.ts:101), so "after discounts" reduces to subtotal.
| S2 | Delivery ETAs: metro 2–4, other 4–7, remote 7–10 business days; dispatch 24–48h (`shipping.md:32-42`, `faq.md:49`) | `DEFAULT_SHIPPING_RULES` in `src/lib/services/shipping-service.ts:18-52`: metro 1–2, rest 3–5, remote 5–8 days; tiered fees ₹49+₹15/item, ₹79+₹20/item, ₹129+₹30/item; remote free threshold ₹1,999 | **CONTRADICTED** | The `estimate_shipping` Grade tool uses these tiered rules (`estimateShippingForProduct`, shipping-service.ts:146), so Grade's shipping estimate can disagree with the flat ₹79/free ≥ ₹999 charged by checkout. No dispatch-SLA job exists.
| S3 | Tiered base/per-item shipping rates vs flat ₹79 charged at checkout | `money.ts:59-81` vs `shipping-service.ts:18-52` | **CONTRADICTED (internal)** | Checkout does not use `shipping-service` rates; policy text matches checkout, not the estimate tool. Owner decision OD-5.
| S4 | Tracking number emailed on `SHIPPED`; latest status in account; up to two delivery attempts; split shipments (`shipping.md:44-50,62-64`) | No courier/tracking integration; `OrderStatus` enum has no tracking fields; admin can set `PROCESSING/SHIPPED/DELIVERED` only (`src/lib/validation/schemas.ts:173-175`); no delivery-attempt or split-shipment model | **DOC-ONLY** | Grade's policy answer quotes the text but must not claim live tracking it cannot see.
| S5 | Remote PIN list / "serviceable PIN codes" (`shipping.md:17-22`) | `shipping-service.ts:56-66` has metro/remote PIN prefix lists for estimates only; `estimate_shipping` checks them; checkout does not validate PIN codes | **PARTIAL** | Address validation at checkout does not reject unserviceable PINs.
| S6 | "Demo storefront" note in shipping policy (`shipping.md:66-70`) vs 2,000-product storefront | `docs/CATALOG.md` describes a full 2,000-product catalog; README describes 13 aisles | **OUTDATED TEXT** | Draft fix in `docs/policy-drafts/orders-shipping-returns.md`.

## 3. Payments, pricing and checkout

| # | Policy promise (source) | Backend evidence | Status | Notes |
| --- | --- | --- | --- | --- |
| P1 | Prices in INR; GST shown as a separate line at 18% on discounted subtotal (`payments.md:21`, `faq.md`) | `TAX_RATE_BPS = 1_800` and `calculateTotals` compute 18% tax on subtotal − discount and add it to total (`src/lib/money.ts:4,59-81`); cart/checkout surface `taxMinor` | **PARTIAL / CONTRADICTED wording** | Tax is added on top of listed prices, while `terms.md` says prices are "inclusive of applicable taxes" — conflicting. No invoice/GSTIN model or invoice email.
| P2 | Stripe card / Razorpay UPI / netbanking availability indicated at checkout (`payments.md:23-31`) | `src/lib/services/checkout-service.ts:83-92` `assertPaymentMethodAvailable` only gates COD behind `PAYMENTS_COD_ENABLED`; provider UI gating is elsewhere in env config | **PARTIAL** | No policy claim that a specific provider is live in every environment; Grade must not promise a method without live env/config evidence.
| P3 | COD eligible for orders ₹500–₹50,000 on eligible PIN codes, ₹0 COD fee, OTP handover (`payments.md:29-47`, `faq.md:32-38`) | `checkout-service.ts:83-92` checks only the env flag; no min/max amount bounds, no COD eligibility by PIN, no OTP handover flow. Shipping rule has `codAvailable` per zone but checkout does not consult it | **PARTIAL / DOC-ONLY** | A ₹100 or ₹5,00,000 COD order is not blocked by the backend today. Owner decision OD-4.
| P4 | Coupons, promotional credits, minimum-order-value conditions, clawback (`payments.md`, `refund.md:37-40`, `faq.md`) | No `Coupon`/`Promotion` model in `prisma/schema.prisma`; cart totals hard-code `discountMinor: 0` (`cart-service.ts:101`); checkout does not accept a coupon | **DOC-ONLY** | Do not mention coupon codes as a working feature.
| P5 | Refunds to original payment method through Stripe/Razorpay; COD by UPI/bank transfer (`refund.md:57-61`) | No refund initiation; only inbound Stripe `charge.refunded` → `handleFullRefund` (`order-service.ts:339`) | **DOC-ONLY** | — |
| P6 | Payment security: no full card/CVV/UPI PIN storage; provider webhook signature verification; idempotency (`payments.md:49-57`, `docs/SECURITY.md`) | Webhook signature checks in `src/lib/services/webhook-service.ts`; idempotency keys in checkout (`checkout-service.ts:96-130`); inventory reservation/atomic decrement in order transaction; no card data fields in `Payment` model (`prisma/schema.prisma:368+`) | **ENFORCED** | Keep as-is; do not weaken.
| P7 | Invoice/receipt email for every order; email on refund initiation (`payments.md`, `refund.md:65`) | Order emails exist? Email service files in `src/lib/email/`; refund-initiation email does not exist | **PARTIAL** | Verify operational email delivery separately; refund email is DOC-ONLY.

## 4. Accounts, security and privacy

| # | Policy promise (source) | Backend evidence | Status | Notes |
| --- | --- | --- | --- | --- |
| A1 | Passwords ≥10 chars with upper/lower/number, Argon2id hashed; reset link expiry; email verification 24h (`account.md`, `docs/SECURITY.md`) | `src/lib/services/auth-service.ts`, `docs/ARCHITECTURE.md`, `docs/API.md`; auth-lifecycle tests cover reset/verify/Google flows (`tests/auth-lifecycle.test.ts`, 34 tests) | **ENFORCED** | — |
| A2 | Google sign-in with verified email; JWT 15 min + rotating refresh; session/device revocation (`account.md`) | Auth.js Google provider + server-side ID-token verification; `docs/ARCHITECTURE.md`; `tests/auth.test.ts` | **ENFORCED** | — |
| A3 | Delete account from account → Security (immediate, irreversible); deletes profile, addresses, etc. (`account.md`) | Account deletion service + tests in `tests/auth-lifecycle.test.ts`; active unpaid-order cancellation on delete referenced in order-service notes (`order-service.ts:18,193,220`) | **ENFORCED (verify exclusions at release)** | Confirm in owner sign-off which order records are legally retained (OD-10).
| A4 | Guest order linking after sign-up (`account.md`) | Guest checkout exists (`checkout-service.ts` guest path); no explicit guest-to-account order-link workflow found in services | **DOC-ONLY / PARTIAL** | Draft marks as proposed until implemented.
| A5 | Cookies: only essential first-party cookies; `sg_vid` visitor cookie; `shopgrade_cookie_consent_v1`; **no chat transcript stored server-side** (`cookies.md`) | `src/app/api/agent/route.ts` sets `sg_vid` visitor cookie; conversation history is stored server-side for 30 minutes under `agent:conv:v1:<conversationKey>` (`src/lib/ai/grade/session.ts:10,199,228`); browser stores `shopgrade_grade_thread_v1` in sessionStorage (`src/components/store/assistant-chat.tsx:41`) | **CONTRADICTED** | `cookies.md` both omits `sg_vid` and wrongly says no chat transcript is stored. Grade must not repeat that false denial. Draft fix in `docs/policy-drafts/support-admin-fraud-incident.md`.
| A6 | Privacy: what data is collected, purposes, retention (backup purge within 90 days, tax records 8 years) (`privacy.md`) | Data categories match schema for accounts/orders/payments; **retention periods are not scheduled or verifiable in code**; no log-retention config; no backup-purge job in repo | **PARTIAL / UNVERIFIABLE** | Owner/ops evidence needed (OD-9). Do not promise "deleted within 90 days" in chat.
| A7 | Analytics only if configured; no third-party advertising cookies (`cookies.md`) | No analytics snippet/keys in repo; no third-party ad pixels found | **UNVERIFIABLE (deployment dependent)** | Confirm with deployment config before publishing.
| A8 | Assistant safety: never asks for OTP, UPI PIN, CVV, card numbers; no passwords (`multiple policies`, `docs/ASSISTANT.md`) | `GRADE_SYSTEM_PROMPT` (`src/lib/ai/grade/agent.ts`) lists forbidden data; scope gate refuses probes (`scope.ts` **new**); no Grade tool accepts card/OTP/UPI PIN inputs | **ENFORCED** | Never weaken.

## 5. Terms, catalog and assistant-specific statements

| # | Policy/statement | Evidence | Status | Notes |
| --- | --- | --- | --- | --- |
| T1 | `terms.md` §3 describes "demo fashion catalog (Men, Women, Boys and Girls)" | `docs/CATALOG.md`: 2,000 products, 13 aisles; `/products` catalog; `tests/demo-catalog.test.ts` | **OUTDATED TEXT** | Draft fix in `docs/policy-drafts/catalog-provenance.md`.
| T2 | `terms.md` §9 says catalog descriptions/artwork are generated for the demo | `docs/CATALOG.md`: authentic dataset content — ABO CC BY 4.0 (1,895 products) + DummyJSON MIT (105 products) | **CONTRADICTED** | Draft fix in `docs/policy-drafts/catalog-provenance.md`.
| T3 | Assistant transcript retention / memory (`account.md`/`cookies.md` vs `docs/ASSISTANT.md`) | `docs/ASSISTANT.md` describes 30-min Redis history; `session.ts:10,199,228`; `docs/policy-audit/THREAT-MODEL.md` | **CONTRADICTED in cookies.md** | Disclose server-side 30-minute session history and visitor cookie in draft.
| T4 | Grade capability claims (chat can cancel/refund/modify orders) | No mutation tools besides `place_demo_order`; `GRADE_TOOL_NAMES` in `src/lib/ai/grade/tools.ts:27-34`; new scope gate + escalation `scope.ts` **(new)**; system prompt updated to forbid claiming financial actions | **ENFORCED after change** | 6 tools unchanged.
| T5 | Shipping "delivery attempts / courier" and "refund on refusal" process claims | No courier integration | **DOC-ONLY** | — |

## 6. Prisma schema gaps relative to policy

`prisma/schema.prisma` (base commit) defines `Order` (line 286), `OrderItem` (317), `OrderEvent` (356), `Payment` (368), `InventoryReservation`, `WebhookEvent` and standard auth/catalog/cart tables. It has **no** models for:

- Return / exchange / RMA requests, return authorisation, pickup scheduling, inspection results
- Refund requests, partial refunds, refund line items, COD payout details, reconciliation records
- Cancellation requests (customer-facing)
- Coupons / promotions / promotional credits
- Warranty registrations or claims
- Shipment tracking, delivery attempts, split shipments
- Support tickets or escalation queue

Every policy promise that depends on these models is **DOC-ONLY** until an approved schema + server workflow exists. The new deterministic refund protocol is intentionally a pure library with no persistence so that it cannot move money or change state before those workflows are approved and built.

## 7. Summary counts (material items above)

| Status | Count |
| --- | --- |
| ENFORCED | 6 (S1 checkout, P6, A1, A2, A3, A8) + T4 after change |
| PARTIAL | 5 (S5, P1, P2, P3, A6, P7) |
| DOC-ONLY | 15+ (R1–R11, S4, P4, P5, A4, T5) |
| CONTRADICTED / OUTDATED | 7 (R1 button, S2/S3, P1 wording, A5, T1, T2, T3) |
| UNVERIFIABLE (needs owner/ops) | 2 (A6 retention, A7 analytics) |

Counts are indicative; the per-row tables above are authoritative. Each gap maps to an owner decision in `OWNER-DECISIONS.md` and a proposed draft in `docs/policy-drafts/`.
