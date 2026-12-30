# ShopGrade architecture

## Shape of the system

ShopGrade is one Next.js 15 App Router application plus one standalone BullMQ worker that share the same PostgreSQL database, Redis instance, Meilisearch index and S3 bucket.

```text
Browser / Admin SPA
        |
        v
Next.js route handlers (src/app/api)  ---- Prometheus /api/metrics
   |        |          |          |
   v        v          v          v
PostgreSQL Redis     Meilisearch   S3 (presigned + CDN)
   ^        ^          ^          ^
   |        |          |          |
BullMQ worker (src/worker) ---------+  emails, search-sync, image-processing,
                                          outbox-relay, reservation-expiry
```

Every external dependency except PostgreSQL has an explicit degraded path or a deliberate 503. PostgreSQL and `AUTH_SECRET` are required in production.

## Request flow

1. `withApi` in `src/lib/http.ts` wraps every route handler. It assigns a request ID, enforces same-origin checks on mutating requests, applies the optional route rate limit, maps `ApiError`, Zod and Prisma errors to a stable JSON envelope, records HTTP metrics and emits one structured log line per request.
2. Authentication resolves the `sg_access` JWT cookie in `src/lib/auth/session.ts`. API routes call `requireUser()` or `requireRole([...])`; pages call `requireUser()` / `requireRole()` and redirect to `/login`.
3. Handlers validate input with Zod from `src/lib/validation/schemas.ts` and delegate to services under `src/lib/services`.
4. Services own transactions, cache keys, invalidation and outbox writes. Route handlers do not contain business logic.

## Data model

19 Prisma models in `prisma/schema.prisma`:

- Identity: `User`, `OAuthAccount`, `RefreshToken`, `Address`.
- Catalog: `Category`, `Product`, `ProductVariant`, `ProductImage`.
- Commerce: `Cart`, `CartItem`, `Order`, `OrderItem`, `InventoryReservation`, `OrderEvent`, `Payment`.
- Reliability: `WebhookEvent`, `IdempotencyKey`, `OutboxEvent`, `AuditLog`.

Money is stored as PostgreSQL `Decimal(12, 2)` and converted at service boundaries to integer minor units (`src/lib/money.ts`). Prices on order items, totals, currency, addresses and notes are snapshotted so later catalog edits never mutate historical orders.

`Product.catalogSource` distinguishes dataset-backed `DEMO` records, `UNVERIFIED` records and intended `SUPPLIER` records. `DEMO` listings use real names, brands, descriptions and images from documented public datasets (ABO CC BY 4.0, DummyJSON MIT) with deterministically simulated INR price, discount, rating, review count and stock; they are purchasable in the demo but clearly labelled as simulated. `UNVERIFIED` listings cannot be added to a cart or checked out, and `SUPPLIER` is reserved for verified supplier feeds (importer not implemented yet). The rules live in `src/lib/catalog/source.ts` and are enforced by cart and checkout services.

### Inventory

`ProductVariant` carries `stock` (physical units) and `reserved` (held units). Available units are `stock - reserved`.

- `reserveInventory` runs one conditional `UPDATE ... WHERE ("stock" - "reserved") >= quantity AND "isActive" = true` per line inside the checkout transaction, in deterministic variant order. If any line fails, the transaction rolls back and checkout returns `409`.
- Payment consumes reservations and reduces physical `stock` in the same transaction as the order status update.
- Cancellation, expiry and webhook-driven release only decrement `reserved` once because each reservation row moves from `RESERVED` to exactly one terminal state with a conditional update.
- A refund restocks units exactly once per `charge.refunded` event; duplicate refund webhooks are detected by order state.

### Checkout and payments

`src/lib/services/checkout-service.ts`:

1. Claims an idempotency record keyed by `(userId, Idempotency-Key)` with a canonical request hash. A replay with the same hash returns the original response; the same key with a different payload returns `409`.
2. Locks the user's active cart, recomputes totals from current prices, creates the order in `PAYMENT_PENDING`, reserves inventory and writes an order event inside one transaction.
3. Creates a Stripe Checkout Session with `client_reference_id` and `metadata.orderId`.
4. Stores the session ID/URL on the payment and completes the idempotency record. If Stripe fails, the order is cancelled and reservations are released so stock is never trapped.

`src/lib/services/webhook-service.ts` verifies raw-body signatures through the Stripe SDK, inserts each `event.id` into `WebhookEvent` under a unique constraint and processes only the first delivery. Handled events: `checkout.session.completed`, `payment_intent.succeeded`, `checkout.session.expired`, `payment_intent.payment_failed`, `charge.refunded`. Paid events for orders that were already cancelled trigger a compensating Stripe refund. Fulfilment transitions are validated by `src/lib/domain/orders.ts` (`PAID -> PROCESSING -> SHIPPED -> DELIVERED`, cancellations only from unpaid states, refunds from paid-like states).

### Cart

Guests receive an httpOnly `sg_cart` cookie that references a cart row through a hashed token. Logged-in users use their active `Cart`. On login or registration the guest cart is merged into the user's active cart inside a transaction guarded by a PostgreSQL transaction advisory lock and row locks, then the guest cookie is cleared.

### Auth

- Passwords: Argon2id via `@node-rs/argon2`.
- Access token: JWT (`jose`), 15 minutes, `sg_access` cookie scoped to `/`.
- Refresh token: 48-byte opaque random token, stored as SHA-256, `sg_refresh` cookie scoped to `/api/auth`, rotated on every refresh. Reuse of a rotated token revokes the whole token family.
- Google OIDC: authorization code + PKCE, signed state cookie, account linking by verified email.
- RBAC: `CUSTOMER`, `SELLER`, `ADMIN`. Sellers can manage only products they own; admin-only endpoints cover orders, metrics and categories.

## Search

Meilisearch is the primary search backend (`src/lib/search/meili.ts`). Documents contain title, brand, description, category, tags, price, rating, status and availability. Index settings configure searchable attributes, filterable facets, sortable fields and `pagination.maxTotalHits = 20000`.

`src/lib/services/search-service.ts` uses Meilisearch when configured and healthy, and falls back to PostgreSQL full-text + trigram search otherwise. The fallback is capped: 1,000 full-text matches, 2,000 tag rows scanned and 1,000 candidates for relevance ordering. Search sync is eventually consistent through the `search-sync` queue; the admin product form, create and update paths enqueue sync/delete jobs and product detail cache keys are versioned so stale pages expire quickly.

## Media pipeline

1. Admin requests `POST /api/admin/products/:id/images/presign` with content type and byte size (max 8 MB; JPEG/PNG/WebP/AVIF only) and receives a presigned S3 PUT URL under `products/<productId>/<uuid>.<ext>`.
2. The browser uploads directly to S3-compatible storage.
3. `POST /api/admin/products/:id/images/finalize` creates a `PROCESSING` `ProductImage` row and enqueues an `image-processing` job.
4. The worker downloads the original, uses sharp to produce 320/640/1280 px AVIF and WebP derivatives, stores them, marks the image `READY` and invalidates product caches. Failed jobs mark the image `FAILED` and leave the original key for inspection.

Public URLs come from `S3_PUBLIC_BASE_URL` or `CDN_URL_PREFIX`. The local LocalStack policy allows public reads on the whole bucket for convenience, which also exposes originals; restrict production bucket reads to processed-derivative prefixes or serve them through signed CDN URLs.

## Queues and outbox

Queues (`src/lib/queue/client.ts`): `emails`, `search-sync`, `image-processing`, `outbox-relay`, `reservation-expiry`. The worker uses one Redis connection per queue with configurable concurrency and a limiter.

Domain transactions write `OutboxEvent` rows for notifications. The `outbox-relay` repeatable job every 10 seconds (configurable) claims up to 50 pending events and enqueues email jobs, marking events published or failed. Reservation expiry runs every 60 seconds (configurable) and releases up to 100 expired holds per run, cancelling unpaid orders.

If Redis is not configured, enqueue paths are skipped and the API continues to serve reads and writes; this is acceptable for local development only.

## Caching

`src/lib/cache.ts` provides Redis cache-aside with `cacheTtl` budgets: product detail (short TTL, versioned invalidation on update), search facets/filters and non-critical metadata. When Redis is unavailable the cache falls back to an in-process map with size and TTL bounds so a Redis outage does not take down the storefront. Anything that affects money or stock is read from PostgreSQL.

## Observability

- Logs: Pino JSON with request ID, method, route, status, duration and IP, plus worker job events.
- Metrics: `/api/metrics` in Prometheus format, protected by `METRICS_TOKEN` with a constant-time comparison; when the token is unset in production the route returns `404`, and in development it is public.
- Traces: OpenTelemetry Node SDK with OTLP HTTP export when `OTEL_EXPORTER_OTLP_ENDPOINT` is set; instrumentation is loaded through `src/instrumentation.ts`.
- Errors: Sentry capture for unhandled API errors when `SENTRY_DSN` is set.
- Audit: admin product/order mutations write `AuditLog` rows with actor, action, entity and diff metadata.

## Scaling and capacity budgets

The design scales horizontally at the web tier (stateless sessions in cookies, Redis-backed rate limits and locks, PostgreSQL as source of truth) and at the worker tier (BullMQ queues). Known fixed budgets are documented in the README and enforced in code: page size <= 48, cart line <= 10, search pagination <= 500 pages, Meilisearch window 20,000 hits, image 8 MB, checkout 10/minute/user, auth 10/minute/IP, worker concurrency and limiter via env.

Before raising any of these, run a load test that covers database connection count (use a pooler such as PgBouncer or Prisma Accelerate/Data Proxy in front of Postgres), Redis memory (`noeviction` is configured intentionally so queue data is not silently evicted) and Stripe/webhook throughput.

## Zero-downtime migration notes

- Migrations are plain SQL under `prisma/migrations` and applied with `prisma migrate deploy`.
- Use expand/contract: add nullable columns or new tables first, deploy compatible code, backfill in batches, then drop old columns in a later release.
- Do not rename columns or change types in the same deploy as code that uses them.
- Long index builds should use `CREATE INDEX CONCURRENTLY` outside a transaction (Prisma migrations wrapping it in a transaction need a hand-edited migration).
- Run migrations as a release step before starting new web/worker containers. The current Compose setup runs migrations manually via `docker compose --profile full run --rm worker pnpm db:migrate`.
