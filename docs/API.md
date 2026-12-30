# ShopGrade API reference

All endpoints are JSON over HTTP under `/api`. Prices in responses are integer minor units (paise for INR) unless noted; admin product create/update accept decimal major units (`price`, `compareAtPrice`).

## Conventions

- **Auth**: session cookies `sg_access` (JWT, 15 min) and `sg_refresh` (opaque, rotated, scoped to `/api/auth`). Send cookies with requests; guest carts use the `sg_cart` cookie issued by `GET /api/cart`.
- **Mutations**: `POST`/`PATCH`/`PUT`/`DELETE` require `Content-Type: application/json` where a body exists and must be same-origin (browser `Origin` must match the host or `APP_URL`). Requests with a foreign `Origin` receive `403`.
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

Response: `{ products: ProductCard[], total, page, limit, pages, backend: "meilisearch" | "postgres", facets: { categories, brands, tags, price }, query }`. Product cards include `catalogSource` (`DEMO`, `UNVERIFIED` or `SUPPLIER`) and `purchasable`. `DEMO` (dataset-backed demo listing with simulated INR commercial fields) and `SUPPLIER` listings are purchasable; `UNVERIFIED` listings are not. Rate limit 120/min/IP.

### `GET /api/products/:slug`

Returns `{ product: ProductDetail }` for `ACTIVE` products; `404` for drafts/archived/unknown slugs. Product includes `images`, `variants` with `available`/`inStock`, specs and category. Cache `s-maxage=30`.

### `GET /api/search/products?q=`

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

### `GET /api/auth/oauth/google`

Redirects to Google with PKCE (`S256`) and a signed state cookie. Returns `503` when Google OAuth is not configured.

### `GET /api/auth/oauth/google/callback`

Validates state and code, links or creates a `CUSTOMER` account, sets session cookies and redirects to the `next` path. Failures redirect to `/login` with an error code or return `400` for invalid state.

## Checkout and orders (authenticated)

### `POST /api/checkout`

Headers: `Idempotency-Key: <1..128 chars>` (required).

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
  "notes": "optional max 500"
}
```

Responses:

- `201 { orderId, orderNumber, checkoutUrl, totalMinor, currency }` — order created in `PAYMENT_PENDING`, stock reserved, Stripe Checkout Session created. Replaying with the same key and same payload returns the same `201` body without creating a new order; same key with a different payload returns `409`.
- `400` empty cart or missing key; `409` insufficient stock (nothing is reserved); `503` Stripe not configured.
- Rate limit 10/min/user. Cart must be non-empty; the cart is marked converted inside the checkout transaction.

### `GET /api/orders`

Returns `{ orders: [...] }` for the current user, newest first, including items and totals. Order statuses: `PENDING`, `PAYMENT_PENDING`, `PAID`, `PROCESSING`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `REFUNDED`. Rate limit 60/min/IP. There is no separate customer order-detail API route; the account page uses this list.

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

Body: `{ "contentType": "image/png", "size": 12345 }` (JPEG/PNG/WebP/AVIF; size <= 8 MB). Returns `{ uploadUrl, key, headers }` (and expiry metadata). PUT the file bytes directly to `uploadUrl` with `headers`. Rate limit 30/min/IP.

### `POST /api/admin/products/:id/images/finalize` (`ADMIN`, `SELLER`)

Body: `{ "key": "products/<productId>/<file>", "alt": "optional", "position": 0 }`. Returns `201 { imageId, status: "PENDING", queued: boolean }`. The worker produces AVIF/WebP derivatives and marks the image `READY` or `FAILED`. Rate limit 60/min/IP.

### `GET /api/admin/orders` (`ADMIN`)

Query: `status` (order status), `page` (>=1), `limit` (1..100). Returns `{ orders, total, page, limit, pages }` with payment status and customer details. Rate limit 120/min/IP.

### `PATCH /api/admin/orders/:id/status` (`ADMIN`)

Body: `{ "status": "PROCESSING" | "SHIPPED" | "DELIVERED" }`. Only valid forward transitions from `PAID` are allowed; invalid transitions return `409`. Each change writes an `OrderEvent` and `AuditLog`.

### `GET /api/admin/categories` (`ADMIN`, `SELLER`)

Returns `{ categories: [{ id, name, slug, productCount? }] }` for product forms.

## Payments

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
| `POST /api/checkout` | 10/min/user |
| `GET /api/products` | 120/min/IP |
| `GET /api/search/products` | 90/min/IP |
| Cart add | 90/min/IP |
| Cart update / remove | 120/min/IP each |
| Admin product writes | 60/min/IP |
| Admin image presign / finalize | 30/min/IP, 60/min/IP |
| Admin order list | 120/min/IP |

Exceeded limits return `429` with `error.code = "RATE_LIMITED"`.
