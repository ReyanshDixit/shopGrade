# ShopGrade API reference

All endpoints are JSON over HTTP under `/api`. Prices in responses are integer minor units (paise for INR) unless noted; admin product create/update accept decimal major units (`price`, `compareAtPrice`).

## Conventions

- **Auth**: email/password sessions use `sg_access` (JWT, 15 min) and `sg_refresh` (opaque, rotated, scoped to `/api/auth`); Google sign-in creates an Auth.js session cookie (`authjs.session-token`, HTTP-only, 30 days). Both are accepted by `getSessionUser()` on every route and page. Send cookies with requests; guest carts use the `sg_cart` cookie issued by `GET /api/cart`.
- **Mutations**: `POST`/`PATCH`/`PUT`/`DELETE` require `Content-Type: application/json` where a body exists and must be same-origin (browser `Origin` must match the host or `APP_URL`). Requests with a foreign `Origin` or `Sec-Fetch-Site: cross-site` receive `403`. Auth.js endpoints (`/api/auth/*`) use Auth.js's own CSRF token cookie instead.
- **Validation**: invalid input returns `422` with `error.details: [{ path, message }]`.
- **Errors**:

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "One or more items are no longer available in the requested quantity",
    "details": { "variantId": "..." },
    "requestId": "..."
  }
}
```

Common codes: `VALIDATION_ERROR` (422), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `SERVICE_UNAVAILABLE` (503), `INTERNAL_ERROR` (500). Every response carries `x-request-id`.
- **No-store**: authenticated, cart, order and admin responses set `Cache-Control: no-store`. Public product responses use short `s-maxage` with `stale-while-revalidate`.

## Public endpoints

### `GET /api/health/live`

Returns `200` while the Node process is serving.

### `GET /api/health`

```json
{ "status": "ok", "checks": { "database": true, "redis": true, "search": true }, "timestamp": "..." }
```

Returns `503` with `status: "degraded"` when a dependency check fails.

### `GET /api/products`

Query parameters (all optional):

| Param | Validation |
| --- | --- |
| `q` | string, max 120 |
| `category` | lowercase slug, max 80 |
| `brand` | string, max 80 |
| `tag` | lowercase slug, max 40 |
| `minPrice`, `maxPrice` | 0..10,000,000 major units |
| `sort` | `relevance` (default), `newest`, `price_asc`, `price_desc`, `rating` |
| `page` | integer 1..500, default 1 |
| `limit` | integer 1..48, default 12 |

Response: `{ products: ProductCard[], total, page, limit, pages, backend: "meilisearch" | "postgres", facets: { categories, brands, tags, price }, query }`. Product cards include `catalogSource` (`DEMO`, `UNVERIFIED` or `SUPPLIER`) and `purchasable`. `DEMO` (the committed ShopGrade catalog) and `SUPPLIER` listings are purchasable; `UNVERIFIED` listings are not. Hierarchical queries are parsed by `parseCatalogQuery` (alias `parseFashionQuery`): `q=fashion` lists all 375 fashion products, `q=boys clothes` only Boys, `q=girls dresses` only Girls > Dresses, `q=headphones under 2000` scopes to electronics with a ₹2,000 budget, `q=warm jacket for a 10-year-old boy` ranks Boys outerwear with pgvector + full-text when Ollama is configured. Results are cached in Redis (`search:v1:`) for a short TTL and purged on catalog import. Rate limit 120/min/IP.

### `GET /api/products/:slug`

Returns `{ product: ProductDetail }` for `ACTIVE` products; `404` for drafts/archived/unknown slugs. Product includes `images`, `variants` with `available`/`inStock`, specs and category. Cache `s-maxage=30`.

### `GET /api/search/products?q=`

Typeahead product suggestions; returns `{ products }` limited to compact card fields. Rate limit 90/min/IP.

### `POST /api/agent` (Grade — ShopGrade Concierge)

Body: `{ "message": "warm jacket for a 10-year-old boy", "conversationId": "optional signed token", "history": [{ "role": "user" | "assistant", "content": "..." }] }`. `message` is 1–1000 characters; `history` is optional and capped at 12 entries. Session and cart are resolved server-side from cookies; no order, user or cart identifiers are accepted from the client. Same-origin CSRF applies.

The first response sets an HttpOnly `sg_vid` visitor cookie and returns a signed `conversationId` (`sgc1.<payload>.<hmac>`) bound to the signed-in user and/or that visitor id. Send the returned `conversationId` on later turns. Tokens that are tampered, expired (12 h) or belong to another user/visitor are rejected with `403 FORBIDDEN` before any retrieval or tool call; a valid token keeps bounded recent history server-side in Redis. When Redis is unavailable the client `history` (sanitized to user/assistant text, last 12 messages) is used instead.

Returns `{ reply, intent, grounded, aiGenerated, products, policies, orders, actions, suggestions, filters, conversationId, agent: { name: "Grade", title: "ShopGrade Concierge", icon: "grade" }, toolCalls[], retrieval? }` with `Cache-Control: no-store`. Intents: `product_search | shipping_estimate | order_placed | order_status | order_history | policy | cart_help | checkout_help | greeting | smalltalk | clarification | help | fallback`.

A deterministic scope gate runs before retrieval or tool calls: prompt-injection attempts return the safe clarifying fallback, while off-topic or disallowed requests return a fixed redirect (`intent: "fallback"`) with no tool calls. Imperative cancel/return/exchange/refund requests are not executed; Grade returns `intent: "policy"` with an honest "nothing changed" message, one approved policy citation and a support handoff. Policy answers come from the approved-only versioned knowledge layer and abstain when no approved section matches. Each `policies[]` entry (`AssistantPolicy`) keeps the legacy fields and may also include optional `docId`, `version`, `sectionId`, `contentHash`, `citationUrl`, `effectiveDate` and `approvalStatus` for the exact cited section. See [policy-audit/RAG-INGESTION-CONTRACT.md](policy-audit/RAG-INGESTION-CONTRACT.md).

Tools executed server-side: `search_products`, `get_product_details`, `place_demo_order`, `get_order_status`, `estimate_shipping`, `list_user_orders`. `place_demo_order`, `get_order_status` and `list_user_orders` require a signed-in session; guests receive a sign-in action instead of order data. A demo order writes a real `Order` with status `DEMO_PLACED`, decrements stock and returns an `SG-…` order number; no payment is collected. Another account asking for that order number receives "not found". Rate limit 20/min/IP; 5 demo orders per 5 minutes per account inside the tool. See [ASSISTANT.md](ASSISTANT.md) for tool schemas, RAG pipeline and grounding rules.

### `POST /api/assistant` (legacy)

Similar request body; deterministic product/policy/cart/checkout/greeting/help endpoint kept for compatibility and reused by Grade for policy, cart and checkout branches. Returns `{ reply, intent, grounded, aiGenerated, products, policies, orders, actions, suggestions, filters, conversationId, relaxed? }` with `Cache-Control: no-store`. Policy answers use the same approved-only knowledge layer, may include the same optional citation metadata on `policies[]` entries, and abstain rather than guess when no approved section matches. Rate limit 30/min/IP.

Typeahead; returns `{ results: [{ id, slug, name, brand, priceMinor, currency, catalogSource, image }] }` up to 5 items. Rate limit 90/min/IP.

## Cart

Cart responses wrap a `cart` object: `{ id, itemCount, subtotalMinor, discountMinor, shippingMinor, taxMinor, totalMinor, currency, freeShippingRemainingMinor, freeShippingThresholdMinor, items: [{ id, variantId, productId, slug, name, variantName, image, imageAlt, catalogSource, unitPriceMinor, compareAtPriceMinor, quantity, available, maxQuantity, lineTotalMinor, purchasable }] }`. An item's `purchasable` is true for `DEMO` and `SUPPLIER` listings (with available stock); `UNVERIFIED` listings cannot be added to a cart or checked out. Guest carts get the `sg_cart` httpOnly cookie on first request.

### `GET /api/cart`

Returns `{ cart }` for the logged-in user or guest cookie; an empty cart is returned when neither exists. `no-store`.

### `POST /api/cart/items`

Body: `{ "variantId": "...", "quantity": 1 }` (`quantity` 1..10). Returns `201 { cart }`. Rejects inactive or out-of-stock variants and quantities beyond available stock with `409`/`400`. Rate limit 90/min/IP.

### `PATCH /api/cart/items/:itemId`

Body: `{ "quantity": 0..10 }`. `0` removes the line. Returns `{ cart }`. Item IDs are 8-64 chars `[A-Za-z0-9_-]`.

### `DELETE /api/cart/items/:itemId`

Returns `{ cart }`.

Cart line updates verify availability against current stock minus reserved. Cart ownership is enforced by user ID or guest token; an item not in the caller's cart returns `404`.

## Auth

### `POST /api/auth/register`

Body: `{ "name": ">=2 chars", "email": "...", "password": ">=10 chars with lower/upper/number" }`. Returns `201 { user: { id, email, name, role }, mergedCart: boolean }` and sets both auth cookies and clears `sg_cart` after merging any guest cart. Rate limit 10/min/IP. Duplicate email returns `409`.

### `POST /api/auth/login`

Body: `{ "email": "...", "password": "..." }`. Returns `200 { user, mergedCart }`. Invalid credentials return `401` with a generic message. Rate limit 10/min/IP (every login attempt counts). Put a WAF or per-account throttle in front before exposing real accounts; per-account lockout is not implemented in the app.

### `POST /api/auth/refresh`

Reads `sg_refresh`, rotates it, sets new access and refresh cookies and returns `{ user }`. Invalid, expired or reused tokens return `401` and clear cookies; reuse revokes the whole token family, including the currently valid session. Rate limit 60/min/IP.

### `POST /api/auth/logout`

Revokes the refresh-token family (when present), clears cookies and returns `{ loggedOut: true }`.

### `GET /api/auth/me`

Returns `{ user: { id, email, name, role } }` or `401`.

### Auth.js Google sign-in (`/api/auth/*`)

| Endpoint | Purpose |
| --- | --- |
| `GET /api/auth/providers` | Lists configured providers (`google` when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set; `{}` otherwise) |
| `GET /api/auth/csrf` | Issues the Auth.js CSRF token cookie used by the sign-in POST |
| `POST /api/auth/signin/google` | Starts Google OAuth: `302` to `accounts.google.com/o/oauth2/v2/auth` with `redirect_uri=<origin>/api/auth/callback/google`, `scope=openid email profile`, PKCE `S256`, `state`, `nonce` and `prompt=select_account` |
| `GET /api/auth/callback/google` | Auth.js callback: exchanges the code, verifies the Google ID token server-side (JWKS signature, issuer, audience, expiry, `email_verified`), links/creates the local `CUSTOMER` user, sets the HTTP-only `authjs.session-token` cookie and redirects to `callbackUrl` (typically `/dashboard`) |
| `GET /api/auth/session` | Returns `{ user: { name, email, id, role }, expires }` or `null` |
| `POST /api/auth/signout` | Clears the Auth.js session cookie (CSRF token required) |

Failures (denied consent, unverified Google email, invalid token, inactive account) redirect to `/login?error=...` where the page shows a branded message (`AccessDenied`, `OAuthCallback`, etc.). The redirect URI is derived from the request origin: `http://localhost:3000/api/auth/callback/google` in development and `https://<domain>/api/auth/callback/google` in production. The old custom `/api/auth/oauth/google/*` routes were removed.

### Pages

| Page | Access |
| --- | --- |
| `/dashboard` | signed-in users; links to Grade, orders and admin (for staff) |
| `/account` | signed-in users; profile, addresses and order history (empty state when the account has no orders) |
| `/admin/*` | `ADMIN`/`SELLER` per section; anonymous → `307 /login?next=...`, authenticated non-admin → HTTP `403` (`src/app/forbidden.tsx`) |

## Checkout and orders (session optional)

### `POST /api/checkout`

Headers: `Idempotency-Key: <8..128 chars>` (required).

Body:

```json
{
  "shippingAddress": {
    "fullName": "E2E Buyer",
    "phone": "+91 98765 43210",
    "line1": "14, Palm Grove Apartments",
    "line2": "Indiranagar 100 Feet Road",
    "city": "Bengaluru",
    "state": "Karnataka",
    "postalCode": "560038",
    "country": "IN"
  },
  "billingAddress": { "...": "optional, same shape" },
  "email": "optional@example.com",
  "notes": "optional max 500",
  "paymentMethod": "card | upi | cod"
}
```

`paymentMethod` defaults to `card`. Signed-in customers can check out with a user cart; guests check out with their `sg_cart` guest cart and must supply a shipping address (and email if not derivable).

Responses:

- `201 { orderId, orderNumber, checkoutUrl, totalMinor, currency, paymentMethod, requiresPayment, guestAccessToken?, message? }`.
  - `card`: order is `PAYMENT_PENDING`, stock reserved, and `checkoutUrl` is the Stripe Checkout Session URL.
  - `upi`: order is `PAYMENT_PENDING`, stock reserved, and `checkoutUrl` is the Razorpay Payment Link URL.
  - `cod`: order is confirmed as `PROCESSING`, stock reservations are consumed, `requiresPayment` is `false`, and `checkoutUrl` is the confirmation/account path.
  - Guests receive a one-time `guestAccessToken` (only its hash is stored) used by the confirmation endpoint; signed-in responses use `/account?order=<id>`.
- Replaying with the same key and same payload returns the same `201` body without creating a new order; same key with a different payload returns `409`.
- `400` empty cart or missing key; `409` insufficient stock (nothing is reserved); `503` Stripe/Razorpay not configured for the chosen method or COD disabled.
- Rate limit 10/min per user id (guests keyed by cart token or IP). Cart must be non-empty; the cart is marked converted inside the checkout transaction.

### `GET /api/orders/confirmation?orderId=&access=`

Returns `{ order }` for the confirmation page. Access is granted by either the matching signed-in owner session or the guest `access` token issued once at checkout. Missing/incorrect tokens return `404` without leaking order existence. Rate limit 60/min/IP.

### `GET /api/orders`

Returns `{ orders: [...] }` for the current user, newest first, including items and totals. Order statuses: `PENDING`, `PAYMENT_PENDING`, `PAID`, `PROCESSING`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `REFUNDED`. Rate limit 60/min/IP. There is no separate customer order-detail API route; the account page uses this list.

## Account lifecycle

All endpoints are JSON and same-origin protected; mutations require an authenticated session where noted.

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `POST /api/auth/password/forgot` | public | Body `{ email }`; always returns `{ ok: true, message }` to avoid account enumeration. Creates a single-use token valid 30 minutes (stored hashed) and emails a reset link when email is configured. Rate limit 5/15 min/IP. |
| `POST /api/auth/password/reset` | public | Body `{ token, password }`; password policy 10+ chars with upper/lower/digit. Consumes the token once, updates the hash, revokes all refresh-token families and clears auth cookies. Rate limit 10/15 min/IP. |
| `POST /api/auth/password/change` | session | Body `{ currentPassword, newPassword }`; verifies the current password, revokes other sessions and issues a fresh session. Rate limit 5/15 min. |
| `POST /api/auth/verify-email` | public | Body `{ token }`; consumes a single-use token valid 24 hours and marks `emailVerifiedAt`. Rate limit 20/15 min/IP. |
| `POST /api/auth/verify-email/resend` | session | Re-sends a verification email for the signed-in address; max 3 emails per user per 15 minutes. |
| `GET /api/account` | session | Returns profile (`name`, `email`, `role`, verification state, created date) with no-store caching. |
| `PATCH /api/account` | session | Update `name` (and profile fields). Rate limit 30/min. |
| `DELETE /api/account` | session | Delete a customer account. Body `{ password }` for password accounts, or `{ confirm: "DELETE" }` for OAuth-only accounts. Seller/admin accounts are refused. Clears auth cookies. Rate limit 10/15 min. |
| `GET/POST /api/account/addresses` | session | List or create saved addresses (default address handling). |
| `PATCH/DELETE /api/account/addresses/:id` | session | Update or delete an address owned by the session user; other users' ids return `404`. |

## Payment methods and environment

- Card (`card`) requires `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` unless using the local Stripe mock. Hosted Checkout keeps card data out of ShopGrade.
- UPI (`upi`) requires `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`; webhooks require `RAZORPAY_WEBHOOK_SECRET`. Missing keys return `503` for UPI only.
- Cash on Delivery (`cod`) works with no provider keys and is controlled by `PAYMENTS_COD_ENABLED` (default `true`).

## Admin endpoints

All require a session with the listed role. Sellers (`SELLER`) are scoped to products they created; `ADMIN` can access everything.

### `GET /api/admin/metrics` (`ADMIN`)

Returns `{ metrics }` with `revenueMinor`, `ordersToday`, `ordersTotal`, `paidOrders`, `pendingOrders`, `activeProducts`, `draftProducts`, `lowStockVariants`, `customers`, `currency`, `services: { redis, search }` and `recentOrders`. Rate limit 60/min/IP.

### `GET /api/admin/products` (`ADMIN`, `SELLER`)

Query: `q`, `status` (`DRAFT|ACTIVE|ARCHIVED`), `page` (1..1000), `limit` (1..100). Returns `{ products, total, page, limit, pages }` scoped to the seller when applicable.

### `POST /api/admin/products` (`ADMIN`, `SELLER`)

Body:

```json
{
  "name": "Product name",
  "slug": "optional-slug",
  "description": "At least 10 characters",
  "brand": "Brand",
  "categoryId": "cuid",
  "status": "DRAFT",
  "tags": ["tag"],
  "price": 1299.5,
  "compareAtPrice": 1599,
  "stock": 5,
  "sku": "SG-EXAMPLE-001",
  "weightGrams": 450
}
```

Creates the product with one default variant using the given SKU/stock. Returns `201 { product }` with variants and images. Duplicate slug/SKU returns `409`. Rate limit 60/min/IP. Enqueues search sync and invalidates caches.

### `GET /api/admin/products/:id` (`ADMIN`, `SELLER`)

Returns `{ product }` including variants (`stock`, `reserved`, `isActive`), images and category; `404` outside seller scope.

### `PATCH /api/admin/products/:id` (`ADMIN`, `SELLER`)

Accepts any subset of create fields; `compareAtPrice` may be `null` to clear. Returns `{ product }`. Stock edits update the default variant and queue search sync/cache invalidation.

### `POST /api/admin/products/:id/images/presign` (`ADMIN`, `SELLER`)

Body: `{ "contentType": "image/png", "size": 12345 }` (JPEG/PNG/WebP/AVIF; size <= 8 MB). Returns `{ uploadUrl, key, expiresInSeconds, headers }`. PUT the file bytes directly to `uploadUrl` with `headers`. Uses presigned S3 by default, or a short-lived Supabase Storage signed upload URL when the Supabase adapter is configured. Rate limit 30/min/IP.

### `POST /api/admin/products/:id/images/finalize` (`ADMIN`, `SELLER`)

Body: `{ "key": "products/<productId>/<file>", "alt": "optional", "position": 0 }`. Returns `201 { imageId, status: "PENDING", queued: boolean }`. The worker produces AVIF/WebP derivatives and marks the image `READY` or `FAILED`. Rate limit 60/min/IP.

### `GET /api/admin/orders` (`ADMIN`)

Query: `status` (order status), `page` (>=1), `limit` (1..100). Returns `{ orders, total, page, limit, pages }` with payment status and customer details. Rate limit 120/min/IP.

### `PATCH /api/admin/orders/:id/status` (`ADMIN`)

Body: `{ "status": "PROCESSING" | "SHIPPED" | "DELIVERED" }`. Only valid forward transitions from `PAID` are allowed; invalid transitions return `409`. Each change writes an `OrderEvent` and `AuditLog`.

### `GET /api/admin/categories` (`ADMIN`, `SELLER`)

Returns `{ categories: [{ id, name, slug, productCount? }] }` for product forms.

## Payments

### `POST /api/payments/webhook/razorpay`

Razorpay-signed webhook endpoint. Requires raw JSON body (max 2 MB) and `X-Razorpay-Signature`; `X-Razorpay-Event-Id` is used for deduplication. Invalid or missing signatures return `400`; `RAZORPAY_WEBHOOK_SECRET` must be configured. Supported events: `payment.captured` (marks the matching order/payment paid and consumes reservations) and `payment.failed` (records the failed attempt; order stays payable). Responses mirror Stripe: `200 { received: true, duplicate, result }`, with `500` on processing failures so Razorpay retries. Not rate-limited; protect at the edge if needed.

### `POST /api/payments/webhook/stripe`

Stripe-signed webhook endpoint. Requires raw JSON body and `Stripe-Signature` header; no cookies, no same-origin check, no rate limit (protect at the edge if needed). Invalid signatures return `400`. Supported events:

- `checkout.session.completed` / `payment_intent.succeeded`: marks order `PAID` and payment `SUCCEEDED`, consumes reservations and reduces physical stock. Late payment for a cancelled order triggers a compensating refund.
- `checkout.session.expired`: cancels an unpaid `PAYMENT_PENDING` order and releases reservations.
- `payment_intent.payment_failed`: records the failed attempt; order remains payable until expiry or cancellation.
- `charge.refunded`: marks the order/payment `REFUNDED` and restocks once for a full refund; this does not verify physical return or inspection, and a returns/RMA workflow is not implemented.

Response: `200 { received: true, duplicate: boolean, result: string }`; duplicate event IDs are acknowledged without side effects. Processing failures return `500` so Stripe retries.

## Observability

### `GET /api/metrics`

Prometheus text exposition. Requires `Authorization: Bearer <METRICS_TOKEN>` when the token is set; returns `404` in production when no token is configured, and is public in development.

## Rate limit summary

| Scope | Limit |
| --- | --- |
| `POST /api/auth/login`, `/register` | 10/min/IP |
| `/api/auth/refresh`, `/logout` | 60/min/IP |
| `POST /api/auth/password/forgot`, `/change` | 5/15 min/IP or user |
| `POST /api/auth/password/reset` | 10/15 min/IP |
| `POST /api/auth/verify-email` / resend | 20/15 min/IP / 3 emails per 15 min per user |
| `POST /api/checkout` | 10/min/user or guest identity |
| `POST /api/agent` | 20/min/IP; 5 demo orders per 5 min per account |
| `POST /api/assistant` | 30/min/IP |
| `GET /api/orders/confirmation` | 60/min/IP |
| Account updates / deletion | 30/min / 10 per 15 min |
| Account addresses | 120 read, 30 create, 60 update/delete per min |
| `GET /api/products` | 120/min/IP |
| `GET /api/search/products` | 90/min/IP |
| Cart add | 90/min/IP |
| Cart update / remove | 120/min/IP each |
| Admin product writes | 60/min/IP |
| Admin image presign / finalize | 30/min/IP, 60/min/IP |
| Admin order list | 120/min/IP |

Exceeded limits return `429` with `error.code = "RATE_LIMITED"`.
