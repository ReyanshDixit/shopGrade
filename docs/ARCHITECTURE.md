# ShopGrade architecture

## Shape of the system

ShopGrade is a monorepo-style workspace with two deployables:

- **Storefront** (repository root): one Next.js 15 App Router application plus one standalone BullMQ worker sharing PostgreSQL 16 + pgvector, Redis, Meilisearch, an S3-compatible bucket and a local Ollama instance for Grade.
- **Audit platform** (`platform/`): the privacy-first Shopify storefront audit monorepo (core audit engine, UI kit, web app/PWA, Chrome/Firefox extension, CLI, Fastify + tRPC backend). See [platform/README.md](../platform/README.md).

```text
shopGrade/
├── src/app/                  Storefront pages, admin, API route handlers (incl. /api/agent)
├── src/components/           Storefront, Grade chat/widget, admin, UI primitives
├── src/lib/
│   ├── ai/grade/             Grade identity, system prompt, tools, deterministic + Ollama tool loop
│   ├── ai/                   Legacy deterministic assistant (policy, cart, checkout, greeting, help)
│   ├── auth/                 Auth.js (Google), JWT/refresh cookies, sessions, RBAC, Google ID-token verification
│   ├── search/               Meilisearch adapter, multi-category query parser, pgvector hybrid search
│   ├── services/             Product, search, cart, checkout, orders, shipping rules, admin, auth
│   ├── catalog/              Catalog schema/validator and source rules
│   ├── queue/                BullMQ queues and processors
│   ├── storage/              S3 presign + optional Supabase Storage adapter
│   └── policies/             Policy markdown retrieval
├── src/worker/               BullMQ worker entrypoint
├── prisma/                   Schema, migrations (incl. 20261231000000_grade_agent)
├── data/catalog/             Committed 2,000-product catalog (source of truth)
├── content/policies/         Customer-facing policy library
├── scripts/                  Seed, catalog import/embed, Grade eval, smoke, e2e
├── tests/                    Vitest unit/contract tests
├── docs/                     Architecture, Assistant, Catalog, Migration, Security, Runbook, API
└── platform/                 Audit platform monorepo (separate package, CI workflow)
```

```text
Browser / Admin SPA                         Ollama (local)
        |                                   nomic-embed-text (embeddings)
        v                                   optional chat model (tool planning)
Next.js route handlers (src/app/api)  <------------+
   |        |          |          |          |
   v        v          v          v          v
PostgreSQL  Redis   Meilisearch  S3/CDN   /api/agent (Grade)
 (+ pgvector)            ^
   ^        ^            |
   |        |            |
BullMQ worker ----------+  emails, search-sync, image-processing,
                            outbox-relay, reservation-expiry
```

Every external dependency except PostgreSQL and `AUTH_SECRET` (in production) has an explicit degraded path or a deliberate 503. Ollama is optional: without it Grade uses its deterministic tool loop and PostgreSQL lexical/full-text search.

## Request flow

1. `withApi` in `src/lib/http.ts` wraps every route handler. It assigns a request ID, enforces same-origin checks on mutating requests, applies the optional route rate limit, validates JSON content type and a 1 MB body cap, maps `ApiError`, Zod and Prisma errors to a stable JSON envelope, records HTTP metrics and emits one structured log line per request.
2. Authentication resolves either the legacy password session cookies (`sg_access` JWT + `sg_refresh` opaque token) or the Auth.js session cookie in `src/lib/auth/session.ts`; `getSessionUser()` always re-reads the `User` row from PostgreSQL so role changes and deactivation apply immediately. API routes call `requireUser()` or `requireRole([...])`; pages call `requireUser()` / `requirePageRole()` and redirect to `/login?next=...` when anonymous or render the 403 boundary (`src/app/forbidden.tsx` via `forbidden()`) when authenticated without the role.
3. Handlers validate input with Zod from `src/lib/validation/` and delegate to services under `src/lib/services`. The Grade agent delegates to `src/lib/ai/grade/tools.ts`.
4. Services own transactions, cache keys, invalidation and outbox writes. Route handlers do not contain business logic.

## Data model

22 Prisma models in `prisma/schema.prisma`:

- Identity: `User`, `OAuthAccount`, `VerificationToken`, `RefreshToken`, `Address`.
- Catalog: `Category`, `Product`, `ProductVariant`, `ProductImage`, `ProductEmbedding`, `ShippingRule`.
- Commerce: `Cart`, `CartItem`, `Order`, `OrderItem`, `InventoryReservation`, `OrderEvent`, `Payment`.
- Reliability: `WebhookEvent`, `IdempotencyKey`, `OutboxEvent`, `AuditLog`.

Money is stored as PostgreSQL `Decimal(12, 2)` and converted at service boundaries to integer minor units (`src/lib/money.ts`). Prices on order items, totals, currency, addresses and notes are snapshotted so later catalog edits never mutate historical orders.

### Catalog and pgvector

The catalog has 13 top-level aisles plus a normalized fashion tree: `fashion` → `Men`, `Women`, `Boys`, `Girls` → `tops`, `bottoms`, `dresses`, `outerwear`, `footwear`, `accessories` (39 category nodes; dresses only for Women and Girls). `data/catalog/shopgrade-demo-catalog.json` holds 2,000 authentic dataset products (`sgc` + 12 hex id chars) validated by `src/lib/catalog/catalog.ts`. See [CATALOG.md](CATALOG.md).

Grade conversation state: `src/lib/ai/grade/session.ts` issues HMAC-signed conversation tokens (`sgc1.<payload>.<sig>`) binding an opaque conversation key to a keyed fingerprint of the caller's principal (signed-in user id and/or HttpOnly `sg_vid` visitor cookie). `/api/agent` validates the token before any tool runs, rejects tampered/expired/foreign tokens with `403 FORBIDDEN`, and stores bounded history in Redis under `agent:conv:v2:<key>` (with client history as a fallback when Redis is absent). Guest conversations rotate into fresh account-bound conversations before private responses. Public search results are cached in Redis (`search:v1:` for storefront listings, `search:grade:v2:` for Grade's `search_products` tool) and purged on catalog import.

`ProductEmbedding` stores one row per product embedding: `embedding vector(768)` (pgvector, created by migration `20261231000000_grade_agent`), `model`, `dimensions` and `contentHash`. `pnpm catalog:embed` (`scripts/embed-catalog.ts`) embeds changed products through Ollama `nomic-embed-text` and skips rows whose content hash and model are unchanged.

`ShippingRule` stores deterministic per-zone shipping rules (`metro`, `rest`, `remote`) with ETA days, base/per-item rates in paise, free-shipping threshold and a COD flag. `src/lib/services/shipping-service.ts` seeds and reads them, falling back to the same defaults if the table is empty.

`Product.catalogSource` distinguishes `DEMO` (the committed demo catalog), `UNVERIFIED` (cannot be added to a cart/checked out) and `SUPPLIER` (reserved for verified supplier feeds). Rules live in `src/lib/catalog/source.ts` and are enforced by cart and checkout services.

`OrderStatus` includes `DEMO_PLACED`: real database orders created by Grade's `place_demo_order` tool (stock decremented, item + event written, no payment collected). They appear in `/api/orders`, `/account` and Grade order-status answers exactly like other orders.

### Inventory

`ProductVariant` carries `stock` (physical units) and `reserved` (held units). Available units are `stock - reserved`.

- `reserveInventory` runs one conditional `UPDATE ... WHERE ("stock" - "reserved") >= quantity AND "isActive" = true` per line inside the checkout transaction, in deterministic variant order. If any line fails, the transaction rolls back and checkout returns `409`.
- Payment consumes reservations and reduces physical `stock` in the same transaction as the order status update.
- Cancellation, expiry and webhook-driven release only decrement `reserved` once because each reservation row moves from `RESERVED` to exactly one terminal state with a conditional update.
- A refund restocks units exactly once per `charge.refunded` event; duplicate refund webhooks are detected by order state.
- Grade's `place_demo_order` uses the same conditional stock update inside one transaction (`stock = stock - quantity WHERE stock - reserved >= quantity`), decrementing physical stock directly because no payment reservation follows.

### Checkout and payments

`src/lib/services/checkout-service.ts`:

1. Claims an idempotency record keyed by user id (or guest cart identity) and `Idempotency-Key` with a canonical request hash. A replay with the same hash returns the original response; the same key with a different payload returns `409`.
2. Locks the active cart (user cart or guest cart), recomputes totals from current prices, creates the order in `PAYMENT_PENDING`, reserves inventory and writes an order event inside one transaction. Guests get a one-time access token whose SHA-256 hash is stored on the order for confirmation-page access.
3. Handles the selected `paymentMethod`:
   - `card`: creates a Stripe Checkout Session with `client_reference_id` and `metadata.orderId`.
   - `upi`: creates a Razorpay Payment Link (optional keys) with order notes. A failure cancels the order and releases reservations.
   - `cod`: confirms the order immediately to `PROCESSING`, consumes reservations and writes `order.cod_confirmed` in the same transaction. Disabled when `PAYMENTS_COD_ENABLED=false`.
4. Stores the provider reference/URL on the payment and completes the idempotency record. If a hosted payment session fails, the order is cancelled and reservations are released so stock is never trapped.

`src/lib/services/webhook-service.ts` verifies raw-body signatures through the Stripe SDK, inserts each `event.id` into `WebhookEvent` under a unique constraint and processes only the first delivery. Razorpay webhooks are verified with HMAC-SHA256 over the raw body (`src/lib/payments/razorpay.ts`) and use the same `WebhookEvent` deduplication table. Handled events: `checkout.session.completed`, `payment_intent.succeeded`, `checkout.session.expired`, `payment_intent.payment_failed`, `charge.refunded`. Paid events for orders that were already cancelled trigger a compensating Stripe refund. Fulfilment transitions are validated by `src/lib/domain/orders.ts` (`PAID -> PROCESSING -> SHIPPED -> DELIVERED`, cancellations only from unpaid states, refunds from paid-like states; `DEMO_PLACED` orders can be cancelled by an admin).

### Cart

Guests receive an httpOnly `sg_cart` cookie that references a cart row through a hashed token. Logged-in users use their active `Cart`. On login or registration the guest cart is merged into the user's active cart inside a transaction guarded by a PostgreSQL transaction advisory lock and row locks, then the guest cookie is cleared.

### Auth and RBAC

```text
Browser                    Next.js / Auth.js                       Google
   |  click "Continue with Google"  |                                 |
   |------------------------------->|                                 |
   |  signIn("google",{callbackUrl:"/dashboard"})                     |
   |  302 to accounts.google.com/o/oauth2/v2/auth                     |
   |    (client_id, redirect_uri=/api/auth/callback/google,           |
   |     scope=openid email profile, PKCE S256, state, nonce)         |
   |----------------------------------------------------------------->|
   |  302 /api/auth/callback/google?code=...&state=...                |
   |<-----------------------------------------------------------------|
   |------------------------------->|                                 |
   |                                | exchange code (client secret)    |
   |                                |-------------------------------->|
   |                                | id_token (RS256, JWKS), access   |
   |                                |<--------------------------------|
   |                                | verifyGoogleIdToken():           |
   |                                |  signature via Google JWKS,      |
   |                                |  iss/aud/exp, email_verified     |
   |                                | upsertOAuthUser() -> local User  |
   |                                | jwt/session callback: id, role   |
   |  302 /dashboard + Set-Cookie authjs.session-token (HttpOnly)     |
   |<-------------------------------|                                 |
   |  GET /dashboard /api/agent (cookie) -> getSessionUser()          |
   |     re-reads User row from PostgreSQL (role, isActive)           |
```

- Passwords: Argon2id via `@node-rs/argon2`.
- Legacy email/password sessions: JWT access token (`jose`), 15 minutes, `sg_access` cookie scoped to `/`; 48-byte opaque refresh token stored as SHA-256, `sg_refresh` cookie scoped to `/api/auth`, rotated on every refresh with token-family reuse detection.
- Google sign-in: Auth.js v5 (`next-auth@5.0.0-beta.32`) with only the Google provider, JWT session strategy (30 days), `pages.signIn = "/login"`, `trustHost: true`, `secret: getAuthSecret()`. Configuration lives in `src/lib/auth/auth.ts`; callback route `src/app/api/auth/[...nextauth]/route.ts` serves `/api/auth/callback/google`. The `signIn` callback verifies `account.id_token` server-side with `verifyGoogleIdToken` (`src/lib/auth/google-token.ts`: JWKS signature, issuer `https://accounts.google.com`, audience `GOOGLE_CLIENT_ID`, expiry, `sub`/`email`, `email_verified`), links or creates the local `CUSTOMER` account through `upsertOAuthUser()` and rejects inactive users. `jwt`/`session` callbacks attach the local user `id` and `role`. `GOOGLE_REDIRECT_URI` is not needed; the redirect URI is derived from the request origin.
- `src/app/api/auth/[...nextauth]` uses Auth.js's own CSRF token (`/api/auth/csrf`); every other mutating `/api/*` route is guarded by `withApi`'s same-origin check.
- Account lifecycle: password reset and email verification use single-use, hashed `VerificationToken` rows (30-minute reset TTL, 24-hour verification TTL). Password reset/change revokes refresh-token families. Customers can manage saved addresses and delete their own account (password confirmation, or explicit `DELETE` confirmation for OAuth-only accounts).
- RBAC: `CUSTOMER`, `SELLER`, `ADMIN`. Sellers can manage only products they own; admin-only endpoints cover orders, metrics and categories. Every `/api/admin/*` route calls `requireRole`; every `/admin/*` page calls `requirePageRole` (anonymous → redirect to `/login`, authenticated non-admin → HTTP 403 via `forbidden()` with `experimental.authInterrupts`).

## Search

Search is hierarchical and hybrid:

1. `src/lib/search/fashion-query.ts` (`parseCatalogQuery`, legacy alias `parseFashionQuery`) maps a natural-language query to category slugs plus tokens, age and warmth flags: `fashion` → whole tree, `boys clothes` → Boys only, `girls dresses` → Girls > Dresses, `men dresses` → no products, `warm jacket for a 10-year-old boy` → `boys-outerwear` with tokens `warm jacket`, age 10.
2. `src/lib/search/hybrid-search.ts` is the primary retrieval path when `OLLAMA_BASE_URL` is configured. It embeds the query through Ollama `nomic-embed-text` (768-dim) and runs PostgreSQL SQL scoped to the hierarchy slugs: `ts_rank_cd` full-text rank over name/brand/description/tags/category (45%) blended with pgvector cosine similarity `1 - (embedding <=> query_vector)` (55%), with attribute/size filters. If the embedding is unavailable it ranks hierarchy-scoped candidates lexically; SQL errors fall through to the search service.
3. `src/lib/services/search-service.ts` picks the hybrid Postgres path first when Ollama is configured, otherwise Meilisearch (`src/lib/search/meili.ts`, synced through the `search-sync` queue), and falls back to PostgreSQL full-text + trigram search. The legacy Meilisearch facet/sort paths remain for `/products`.

```text
query ──► parseCatalogQuery ──► parsed { categoryPath, slugs, tokens, age, warmth, size }
   │
   ▼
embed query (Ollama nomic-embed-text) ──► vector(768)         (or null → lexical fallback)
   │
   ▼
SQL over ACTIVE products within category slugs:
   score = 0.45 * ts_rank_cd(tsv, websearch_to_tsquery(tokens))
         + 0.55 * (1 - (pe.embedding <=> $vector))
   ORDER BY score DESC, rating DESC LIMIT n
```

## Grade (ShopGrade Concierge) — RAG and agent tools

Grade is the named shopping agent (`src/lib/ai/grade/agent.ts`): distinct name, Grade logo/avatar, system prompt `GRADE_SYSTEM_PROMPT`. It reuses the deterministic assistant's policy/cart/checkout/greeting/help branches and adds six structured tools:

| Tool | Arguments | Real data touched |
| --- | --- | --- |
| `search_products` | `query`, `limit` | Hybrid pgvector + full-text search over active products, hierarchy filters |
| `get_product_details` | `product_id` | Active product row with category path, attributes, images, variants |
| `place_demo_order` | `product_id`, `quantity`, `address?` | Session-required; one transaction: stock lock/decrement, `Order` (`DEMO_PLACED`), `OrderItem`, `OrderEvent`; no payment |
| `get_order_status` | `order_id` | Session-required; `Order` scoped to `userId = session user`; other users' orders return not found |
| `estimate_shipping` | `product_id`, `destination` | `ShippingRule` for detected zone → cost, ETA dates, free-shipping flag |
| `list_user_orders` | `limit` | Session-required; recent orders scoped to `userId = session user` (newest first, never another account) |

Tool schemas are OpenAI-style function definitions (`GRADE_TOOL_DEFINITIONS` in `src/lib/ai/grade/tools.ts`) validated with Zod in `executeGradeTool`. `post /api/agent` (`src/app/api/agent/route.ts`) validates the request, enforces same-origin CSRF and rate limits (20/min/IP; 5 demo orders per 5 minutes per account inside the tool), resolves session/cart from cookies and returns the reply plus product/order cards, actions, `toolCalls` and `retrieval` metadata.

Pipeline:

```text
offline / backfill (pnpm catalog:embed)
  ACTIVE products ──► embedding text (name, brand, category, tags, description, attributes)
        │
        ▼
  Ollama nomic-embed-text ──► 768-dim vector ──► ProductEmbedding (contentHash, model)

online request
  message ──► parseCatalogQuery ──► policy/cart/checkout/greeting/help/order? ──► deterministic engine
        │ no
        ▼ Grade tool loop (optional Ollama chat model plans tool calls from GRADE_TOOL_DEFINITIONS;
        │                  deterministic planner otherwise; max 4 tool rounds)
        ├─ search_products / get_product_details / estimate_shipping (public; model-planable)
        ├─ place_demo_order / get_order_status / list_user_orders   (session + userId scoped; deterministic only)
        ▼
  grounded reply + cards + toolCalls/retrieval metadata
  (LLM final text accepted only if validateGroundedReply finds no invented amounts/order numbers)
```

If Ollama chat times out or fails, Grade logs a warning and falls back to the deterministic tool loop with the same tool results. Embeddings are validated for 768 dimensions; if Ollama is down, `embedText` returns `null` and search falls back to lexical scoring. Full details: [ASSISTANT.md](ASSISTANT.md).

## Media pipeline

1. Admin requests `POST /api/admin/products/:id/images/presign` with content type and byte size (max 8 MB; JPEG/PNG/WebP/AVIF only) and receives a presigned S3 PUT URL under `products/<productId>/<uuid>.<ext>`.
2. The browser uploads directly to S3-compatible storage.
3. `POST /api/admin/products/:id/images/finalize` creates a `PROCESSING` `ProductImage` row and enqueues an `image-processing` job.
4. The worker downloads the original, uses sharp to produce 320/640/1280 px AVIF and WebP derivatives, stores them, marks the image `READY` and invalidates product caches. Failed jobs mark the image `FAILED` and leave the original key for inspection.

Public URLs come from `CDN_URL_PREFIX`, then the optional Supabase storage public URL, then `S3_PUBLIC_BASE_URL`. Catalog products store their authentic dataset image URLs (`ProductImage.url`, e.g. `m.media-amazon.com` for ABO and `cdn.dummyjson.com` for DummyJSON); the old `/api/catalog/image` SVG route was removed. The LocalStack policy allows public reads on the whole bucket for convenience, which also exposes originals; restrict production bucket reads to processed-derivative prefixes or serve them through signed CDN URLs.

### Optional Supabase storage adapter

`src/lib/storage/supabase.ts` implements the same storage operations as the S3 module through Supabase's Storage REST API using `fetch` (no SDK): signed upload URL creation, service-role upload, download and delete, plus public object URLs. `src/lib/storage/s3.ts` dispatches to Supabase when `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_STORAGE_BUCKET` are all configured, and otherwise keeps the existing S3-compatible path. `CDN_URL_PREFIX` still overrides public URL generation. Supabase is storage-only: products, carts, orders and accounts remain in ShopGrade's PostgreSQL database via Prisma.

## Policy library and deterministic assistant

`content/policies/*.md` holds the 11 policy documents; `src/lib/policies/index.ts` scores sections with whole-word term counts and phrase expansions and returns dense excerpts with deep links. `src/lib/ai/assistant-service.ts` + `query-parser.ts` + `catalog-search.ts` + `order-grounding.ts` handle policy, cart, checkout, greeting, help and fallback turns for Grade and remain the `/api/assistant` legacy endpoint. `src/lib/ai/llm.ts` optionally rewrites deterministic policy/product replies via `AI_BASE_URL`/`AI_MODEL` and validates that no unknown rupee amounts or order numbers appear; it skips order intents.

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

The design scales horizontally at the web tier (stateless sessions in cookies, Redis-backed rate limits and locks, PostgreSQL as source of truth) and at the worker tier (BullMQ queues). Known fixed budgets are documented in the README and enforced in code: page size <= 48, cart line <= 10, search pagination <= 500 pages, Meilisearch window 20,000 hits, image 8 MB, checkout 10/minute/user, auth 10/minute/IP, Grade 20/minute/IP and 5 demo orders per 5 minutes per account, worker concurrency and limiter via env.

Before raising any of these, run a load test that covers database connection count (use a pooler such as PgBouncer or Prisma Accelerate/Data Proxy in front of Postgres), Redis memory (`noeviction` is configured intentionally so queue data is not silently evicted) and Stripe/webhook throughput.

## Zero-downtime migration notes

- Migrations are plain SQL under `prisma/migrations` and applied with `prisma migrate deploy`.
- Use expand/contract: add nullable columns or new tables first, deploy compatible code, backfill in batches, then drop old columns in a later release.
- Do not rename columns or change types in the same deploy as code that uses them.
- Long index builds should use `CREATE INDEX CONCURRENTLY` outside a transaction (Prisma migrations wrapping it in a transaction need a hand-edited migration).
- `CREATE EXTENSION vector` requires a superuser or an extension-allowlisted managed role; confirm the pgvector extension is enabled on the target database before deploying `20261231000000_grade_agent`.
- Run migrations as a release step before starting new web/worker containers. The current Compose setup runs migrations manually via `docker compose --profile full run --rm worker pnpm db:migrate`.
- The phased path from the earlier simulated storefront to the current implementation (and the remaining supplier-data phases) is in [MIGRATION.md](MIGRATION.md).
