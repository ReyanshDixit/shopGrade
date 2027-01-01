# ShopGrade

ShopGrade is a commerce demo platform plus a Shopify storefront audit platform. The storefront is a Next.js 15 application (TypeScript, PostgreSQL + pgvector, Prisma, Redis, BullMQ, Meilisearch, Stripe and optional Razorpay, Supabase and Ollama) with a clean 2,000-product catalog across 13 aisles, **Grade — the ShopGrade Concierge** agent, Google sign-in via Auth.js, server-side RBAC, checkout and observability. The audit platform (`platform/`) is a separate monorepo with the shared audit engine, extension, web app, CLI and backend. Catalog and fulfillment data are demo-grade: authoritative supplier data, tax rules, carrier tracking and returns workflows still need to be supplied before a commercial launch.

## What is included

- **Storefront**: home page, multi-category catalog (fashion plus 12 other aisles), product detail, guest cart, cart merge on login/register, guest and account checkout, order confirmation, account order history (honest empty state; no seeded fake orders), dashboard, privacy, terms and cookie consent.
- **Grade — ShopGrade Concierge**: named conversational RAG/tool agent (own icon, system prompt and `/api/agent` route) with `search_products`, `get_product_details`, `place_demo_order`, `get_order_status`, `estimate_shipping` and `list_user_orders` tools. It handles greetings, thanks, follow-ups, missing/ambiguous context and prompt-injection attempts; conversations use signed tokens bound to the signed-in user or an HttpOnly visitor cookie, browser messages stay in memory and reset on account changes, plus Redis-backed history and search caching (`search:grade:v2:`). Embeddings come from local Ollama `nomic-embed-text` stored in PostgreSQL pgvector; an optional chat provider (local Ollama by default, or OpenRouter/NVIDIA NIM via `AGENT_PROVIDER`) receives only canonical public catalog query filters for one bounded tool proposal and otherwise uses the deterministic grounded loop; account-scoped order tools never go to a model. Demo orders are real `DEMO_PLACED` orders in the database, scoped to the signed-in account. Offline retrieval/grounding evaluation runs via `pnpm agent:eval`. See [docs/ASSISTANT.md](docs/ASSISTANT.md).
- **Catalog**: 2,000 products across 13 top-level categories (fashion 375 across Men/Women/Boys/Girls and six subcategories, electronics 274, grocery 237, furniture 210, home decor 210, home & kitchen 155, beauty & personal care 138, health & wellness 104, sports & fitness 77, books & stationery 64, tools & hardware 63, automotive 50, pet supplies 43; 39 category nodes) with hierarchical + hybrid full-text + vector search (`headphones under ₹2,000`, `fashion`, `boys clothes`, `girls dresses`, `warm jacket for a 10-year-old boy`). Records expose id, name, slug, category path, price, currency, authentic images, description, stock and attributes. See [docs/CATALOG.md](docs/CATALOG.md).
- **Policy library**: 11 customer-facing policy documents (refund, cancellation, returns, shipping, payments, account, privacy, terms, warranty, cookies, FAQ) under `/policies`, with section excerpts cited by Grade.
- **Admin dashboard**: revenue/order metrics, order search and fulfilment transitions, product list/create/edit, and presigned multi-image upload with async processing. Every `/admin/*` page and `/api/admin/*` route enforces `CUSTOMER` < `SELLER` < `ADMIN` RBAC server-side (`403` for authenticated non-admins).
- **Identity**: email/password with Argon2id, JWT access cookies, opaque rotating refresh cookies with reuse detection, **Google sign-in via Auth.js v5** (branded "Continue with Google" button, server-side Google ID-token verification, HTTP-only session cookies, role in session), RBAC for `CUSTOMER`, `SELLER` and `ADMIN`. Self-service password reset, email verification, password change, saved addresses and customer account deletion are built in.
- **Audit platform** (`platform/`): shared 28-check audit engine, React UI kit + Storybook, web app/PWA, Chrome/Firefox extension (manifest permissions narrowed to `storage`, `activeTab`, `scripting`; collector injected into the active tab only), CLI, Fastify + tRPC backend.
- **Inventory**: row-level conditional SQL reservations, reservation lifecycle, expiry sweeper, cancel/release, consume on verified payment, restock on full refund.
- **Payments**: default zero-charge demo checkout with a persisted simulated receipt. Live card/UPI/COD rails require explicit non-demo configuration and supplier-only inventory. Raw-body webhook verification, `WebhookEvent` deduplication, checkout idempotency keys, guest confirmation tokens and automatic refund for late payments on cancelled orders.
- **Search**: multi-category hierarchical query parser + hybrid PostgreSQL full-text (`ts_rank_cd`) and pgvector cosine similarity over Ollama embeddings when Ollama is configured; Redis cache-aside for search results and Grade retrieval; Meilisearch with facets/sort/typeahead otherwise; automatic lexical/PostgreSQL fallbacks.
- **Media**: S3-compatible presigned uploads, sharp processing into 320/640/1280 px AVIF and WebP variants, CDN-ready public URLs. An optional Supabase Storage adapter takes over presign/upload/download/public URLs when `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_STORAGE_BUCKET` are set; local S3 remains the default.
- **Reliability**: BullMQ worker queues for email, search sync, image processing, outbox relay and reservation expiry; Redis cache-aside with in-process fallback.
- **Observability**: Pino structured logs with request IDs, Prometheus metrics, OpenTelemetry OTLP traces and Sentry exception capture.
- **Security**: strict security headers/CSP, same-origin mutation checks, Redis/memory sliding-window rate limits, Zod validation, audit logs, httpOnly cookies.
- **Demo catalog**: 2,000 products in `data/catalog/shopgrade-demo-catalog.json` with authentic names, brands, descriptions and image URLs from Amazon Berkeley Objects (CC BY 4.0, 1,895 products) and DummyJSON (MIT, 105 products). Thirteen top-level aisles plus the fashion subtree (39 category nodes). Prices, discounts, ratings, stock and badges are deterministic demo fields; see `data/catalog/README.md` and [docs/CATALOG.md](docs/CATALOG.md).

## Stack

| Layer | Choice |
| --- | --- |
| Web | Next.js 15.5.7, React 19.1.1, TypeScript 5.9.3, Tailwind CSS 4.1.17, Radix UI, TanStack Query 5, Zod 3 |
| Data | PostgreSQL 16, Prisma 6.19.0 |
| Cache / queues | Redis 7, BullMQ 5.65.1, ioredis 5 |
| Search | PostgreSQL full-text + pgvector hybrid (Ollama `nomic-embed-text`), Meilisearch 1.12, lexical fallback |
| Payments | Stripe Node SDK 18.5.0 (hosted Checkout), Razorpay Payment Links + webhooks (optional), Cash on Delivery |
| Media | S3 API (LocalStack S3 for local dev, any S3-compatible store in production), optional Supabase Storage REST adapter, sharp 0.35.6 |
| Grade agent | Deterministic tool loop in TypeScript; local Ollama (`qwen2.5:7b-instruct` default) or optional OpenRouter/NVIDIA NIM chat planning, pgvector RAG |
| Auth | NextAuth/Auth.js v5 (`next-auth@5.0.0-beta.32`), `jose`, `@node-rs/argon2`, Google OAuth |
| Ops | Vitest 3, ESLint 9, Docker Compose, GitHub Actions, Pino, prom-client, OpenTelemetry, Sentry |

## Quick start

Prerequisites: Node.js 22 LTS (minimum 20.9), pnpm 12.3.4, Docker Desktop/Engine with Compose.

```bash
cp .env.example .env
openssl rand -base64 48
# paste the value into AUTH_SECRET in .env

pnpm install
docker compose up -d postgres redis meilisearch localstack
pnpm db:migrate
pnpm db:seed # local demo users, shipping rules + 2,000-product catalog; refuses production and remote databases by default
# optional: local embeddings + Grade tool planning via Ollama
# ollama pull nomic-embed-text && ollama pull llama3.2:3b
# set OLLAMA_BASE_URL=http://localhost:11434 in .env, then:
pnpm catalog:embed
pnpm dev
```

Start the worker in a second terminal:

```bash
pnpm worker
```

Open http://localhost:3000. The health endpoint is at `/api/health` and should report database, Redis and search as healthy.

### One-command start (infra + web + worker + browser)

```bash
pnpm dev:all
```

This single command creates `.env` from `.env.example` with a random `AUTH_SECRET` if missing, starts PostgreSQL (pgvector), Redis, Meilisearch and LocalStack via Docker Compose, waits for them to be healthy, applies migrations, seeds the demo users and catalog when needed, backfills Grade embeddings if Ollama is reachable, starts the worker and Next.js dev server, then opens http://localhost:3000 in your browser. Press `Ctrl+C` to stop web and worker (Docker services keep running; stop them with `docker compose down`). Use `NO_OPEN=1 pnpm dev:all` to skip opening the browser. Requires Docker Desktop/Engine to be running.

The example leaves authentication, seed and optional service credentials empty. `pnpm dev:all` creates a private `.env` on first launch with randomly generated local authentication and seed passwords. Set optional Meilisearch/S3 configuration locally when needed; otherwise the catalog uses PostgreSQL and remote catalog images.

### Local demo accounts

| Role | Email |
| --- | --- |
| Admin | `admin@shopgrade.local` |
| Seller | `seller@shopgrade.local` |
| Customer | `customer@shopgrade.local` |

Use the private seed passwords in your own `.env` or register a new customer. If no seed password is configured, new fixture accounts receive unknown random passwords and their secrets are never printed. Existing fixture password hashes are retained unless explicitly rotated. For a previously seeded local database, set fresh private seed passwords and rerun the seed only after reviewing the disposable database and catalog refresh options. Do not expose a seeded deployment publicly. `pnpm db:seed` imports/refreshes the 2,000-product catalog and 3 shipping rules, resets the search index and does not create any orders. `pnpm catalog:import` refreshes only the catalog, and `pnpm catalog:embed` backfills 768-dim pgvector embeddings for changed products. Re-running is idempotent (order-referenced rows are updated in place). Use `SEED_REFRESH=false` / `SEED_CLEANUP_LEGACY=false` (or `--no-refresh` / `--no-cleanup` on `pnpm catalog:import`) to change refresh behaviour. The seed blocks `NODE_ENV=production` and non-local database hosts unless `SEED_ALLOW_REMOTE_DATABASE=true` is explicitly set for an intentional non-production demo database.

The catalog contains authentic dataset product names, brands, descriptions and images (see attribution in `data/catalog/README.md`); prices, discounts, ratings, review counts, stock and badges are deterministic demo fields. Do not present it as supplier-authoritative until an authoritative supplier feed is imported; the path to real data is in [docs/CATALOG.md](docs/CATALOG.md) and [docs/MIGRATION.md](docs/MIGRATION.md).

## Payments

For real Stripe test mode:

```bash
stripe listen --forward-to localhost:3000/api/payments/webhook/stripe
```

Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (from `stripe listen`) and leave `STRIPE_API_BASE` empty in `.env`, then restart the web server.

For offline local end-to-end checks, run Stripe's mock API:

```bash
docker run --rm -d --name shopgrade-stripe-mock -p 12111:12111 stripe/stripe-mock:v0.208.0
```

Then set these values in `.env` and restart `pnpm dev` or `pnpm start`:

```dotenv
STRIPE_SECRET_KEY=sk_test_123
STRIPE_WEBHOOK_SECRET=whsec_local_test_secret
STRIPE_API_BASE=http://localhost:12111
```

`scripts/e2e.ts` uses `STRIPE_WEBHOOK_SECRET` to sign webhook payloads exactly as Stripe does. Never point `STRIPE_API_BASE` at an untrusted host in production.

### India payments: UPI, cards and Cash on Delivery

By default, `PAYMENTS_DEMO_MODE=true` (also when unset). Checkout accepts only `paymentMethod: "demo"` for demo inventory, records a zero-charge receipt and a `DEMO_PLACED` order, consumes inventory once, and never initiates a payment or shipment. To test the separately configured supplier-only live rails, explicitly set `PAYMENTS_DEMO_MODE=false`; demo inventory is rejected. See [demo checkout details](docs/DEMO-CHECKOUT.md).

- **Cash on Delivery** needs no provider keys when live rails are explicitly enabled. Set `PAYMENTS_COD_ENABLED=false` to hide it. COD orders are confirmed immediately as `PROCESSING` with payment status `PENDING`, reserve/consume inventory; COD amount and postcode policy gates are not commercially qualified.
- **UPI via Razorpay** activates when `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set. Point the Razorpay webhook to `https://<domain>/api/payments/webhook/razorpay` with `payment.captured` and `payment.failed` events and set `RAZORPAY_WEBHOOK_SECRET`.
- **Guest checkout** works for all methods. A guest receives a one-time `guestAccessToken` (stored hashed on the order and returned once) that unlocks `/checkout/confirmation?orderId=...&access=...`; signed-in customers see the order under `/account`.

## Grade — ShopGrade Concierge and policies

Open `/assistant` (or the floating **Ask Grade** button) and ask in English or Hinglish, for example:

- "Show me headphones under ₹2,000" / "Show grocery snacks" / "Show sofas"
- "Show me boys clothes" / "Show girls dresses" / "warm jacket for a 10-year-old boy"
- "Estimate shipping for a sofa to 560001" / "Estimate shipping for sgc1a2b3c4d5e6f to 560001"
- "Place a demo order for the Blue Frock quantity 1 to 560001" (signed in)
- "Where is my last order?" / "What is your refund timeline?"
- Follow-ups such as "under ₹500", "size L" or "show cheaper ones" keep the previous product context.

`fashion` scopes to all 375 fashion products; `boys clothes` filters to Boys; `girls dresses` filters to Girls > Dresses; `electronics`/`headphones under 2000` scopes to the electronics aisle. Grade searches with hierarchical filters and hybrid full-text + pgvector similarity (Ollama `nomic-embed-text`), estimates shipping from the `ShippingRule` table, and places real `DEMO_PLACED` orders (stock decremented, no payment) or reads order status only for the signed-in account. Conversation tokens are HMAC-signed and bound to the signed-in user or the HttpOnly `sg_vid` visitor cookie; presenting another user's token returns `403 FORBIDDEN`. It works fully without a chat model; when chat planning is enabled the model can only plan the public catalog/shipping tools (six structured tools total; order tools stay deterministic) and its final text is rejected if it invents rupee amounts or order numbers. Policy documents live in `content/policies/` and are served at `/policies` and `/policies/<slug>` (`/privacy` and `/terms` redirect there). Full details, API contract, tool definitions and RAG pipeline: [docs/ASSISTANT.md](docs/ASSISTANT.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Google sign-in (Auth.js)

1. In Google Cloud Console create an OAuth 2.0 Web client and add authorised redirect URIs:
   - Development: `http://localhost:3000/api/auth/callback/google`
   - Production: `https://<your-domain>/api/auth/callback/google`
2. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` (plus `AUTH_SECRET`), then restart.
3. Click **Continue with Google** on `/login`. The browser goes to `/api/auth/signin/google` → Google → `/api/auth/callback/google`; Auth.js verifies the Google ID token server-side against Google's JWKS, links or creates a `CUSTOMER` account, attaches role to the session and redirects to `/dashboard`.

Without both Google variables the button is hidden and `/api/auth/providers` returns `{}`. `GOOGLE_REDIRECT_URI` is not needed anymore.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Next.js dev server with Turbopack |
| `pnpm dev:all` | One-command local stack: Docker infra + migrations + seed + embeddings + worker + web + browser |
| `pnpm build` | Generate Prisma client and build production bundle |
| `pnpm start` | Start built server |
| `pnpm worker` | Start BullMQ workers and repeatable schedulers |
| `pnpm typecheck` | TypeScript strict check |
| `pnpm lint` | ESLint |
| `pnpm test` | Vitest unit tests |
| `pnpm prisma validate` | Validate Prisma schema |
| `pnpm db:migrate` | Apply committed migrations (`prisma migrate deploy`) |
| `pnpm db:seed` | Seed local demo users, shipping rules, import the 2,000-product catalog and reset the search index |
| `pnpm catalog:import` | Refresh only the catalog and search index (`--no-refresh`, `--no-cleanup`) |
| `pnpm catalog:embed` | Backfill 768-dim Ollama embeddings into pgvector for changed products |
| `pnpm agent:eval` | Offline Grade RAG evaluation (hit rate, MRR, category-scope precision) |
| `pnpm search:reindex` | Rebuild the Meilisearch index from PostgreSQL |
| `pnpm smoke` | HTTP smoke test against a running server |
| `pnpm e2e` | Full API end-to-end flow, including signed webhooks |
| `pnpm search:reindex` | Rebuild the Meilisearch index from PostgreSQL in batches |
| `pnpm db:studio` | Prisma Studio |

`pnpm start` emits a warning because `output: "standalone"` is enabled. For a production-like local run use `node .next/standalone/server.js` after copying `.next/static` and `public`, or use the Docker image.

## Full Docker stack

Infrastructure only (recommended for development):

```bash
docker compose up -d postgres redis meilisearch localstack
```

Everything, including web and worker images:

```bash
cp .env.example .env
docker compose --profile full build
docker compose --profile full run --rm worker pnpm db:migrate
docker compose --profile full run --rm worker pnpm db:seed
docker compose --profile full up -d
```

The `web` container listens on port 3000. In Compose, service hostnames are used for Postgres, Redis, Meilisearch and LocalStack; `S3_PUBLIC_BASE_URL` stays browser-reachable at `http://localhost:4566/shopgrade-media`. The `full` profile reads `.env`, so Stripe style secrets such as `$` must be quoted or escaped for Compose interpolation. For production use a secret manager instead of an env file.

Build individual targets:

```bash
docker build --target web -t shopgrade-web .
docker build --target worker -t shopgrade-worker .
```

## Environment

All variables are validated in `src/lib/env.ts`. The important groups are:

- Core: `APP_URL`, `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, token TTLs.
- Search: `MEILISEARCH_URL`, `MEILISEARCH_API_KEY`, `MEILISEARCH_INDEX`. Leave the URL empty to force PostgreSQL search.
- Stripe: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, optional `STRIPE_API_BASE`.
- India payments: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PAYMENTS_COD_ENABLED` (default `true`). COD works without keys; UPI is offered only when Razorpay keys exist.
- Grade / Ollama (optional): `OLLAMA_BASE_URL`, `OLLAMA_EMBED_MODEL` (default `nomic-embed-text`), `OLLAMA_CHAT_MODEL` (default `qwen2.5:7b-instruct`; `llama3.2:3b` works on smaller machines), `OLLAMA_TIMEOUT_MS` (default 12000), `AGENT_LLM_ENABLED` (`false` forces deterministic tool planning while keeping embeddings/hybrid search). Without `OLLAMA_BASE_URL`, Grade runs deterministically and search falls back to lexical/full-text.
- Assistant AI (optional legacy rewriter): `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TIMEOUT_MS`. Without them the deterministic grounded engine handles every request.
- Supabase (optional): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_MEDIA_PUBLIC_BASE_URL`. Used only for media storage when URL, service role key and bucket are present; Postgres/Prisma and local S3 remain the default.
- Google sign-in: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (Auth.js derives the callback as `<origin>/api/auth/callback/google`).
- Storage: `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`, `S3_FORCE_PATH_STYLE`, optional `CDN_URL_PREFIX`. When Supabase storage is configured it replaces S3 for presign, upload, download and derivative public URLs; `CDN_URL_PREFIX` still wins for public URLs.
- Email: `RESEND_API_KEY`, `EMAIL_FROM`. Without a key, email jobs complete as skipped.
- Observability: `LOG_LEVEL`, `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `SENTRY_DSN`, `METRICS_TOKEN`.
- Worker: `WORKER_CONCURRENCY`, `WORKER_RATE_LIMIT_MAX`, `WORKER_RATE_LIMIT_DURATION_MS`, `RESERVATION_TTL_MINUTES`, `OUTBOX_POLL_INTERVAL_MS`, `RESERVATION_SWEEP_INTERVAL_MS`.
- Rate limit: `RATE_LIMIT_FAIL_CLOSED=true` makes Redis errors reject requests instead of using the in-memory fallback.

Optional integrations degrade explicitly: missing Stripe keys return 503 for card checkout, missing Razorpay keys return 503 for UPI, missing S3/Supabase storage rejects uploads, missing Ollama runs Grade deterministically with lexical search, missing Redis uses in-process cache/rate limits and skips queue enqueue paths, missing Meilisearch uses PostgreSQL search, and password-reset/verification email is skipped (logged) without `RESEND_API_KEY`. Production still requires `DATABASE_URL` and `AUTH_SECRET`.

### Optional Supabase storage

1. Create a public bucket (default name `shopgrade-media`; set `SUPABASE_STORAGE_BUCKET` if different) and, if you use a custom CDN/domain, set `SUPABASE_MEDIA_PUBLIC_BASE_URL`.
2. Fill `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_STORAGE_BUCKET` in `.env`. The service-role key is server-only and is never sent to the browser; admin uploads use short-lived signed upload URLs.
3. Restart the app. No schema change is needed. ShopGrade still stores products, carts, orders and accounts in its own PostgreSQL database through Prisma; the Supabase integration is storage-only. Leave the variables blank to keep using local S3/LocalStack.

## Verification

Run `pnpm test`, `pnpm exec tsc --noEmit` and `pnpm lint` for unit and static checks. Integration and end-to-end flows require local disposable services and a disposable database; never run them against production or non-disposable data.

Run `pnpm e2e` only against a disposable database. It creates users, products, orders and stock movements.

## Capacity budgets

These are deliberate caps, not unlimited capacity claims. Raise them only with load tests.

| Budget | Default |
| --- | --- |
| Demo catalog | 2,000 products across 13 top-level aisles plus the fashion subtree (39 category nodes); authentic dataset names/descriptions/images, simulated prices, ratings and stock in PostgreSQL |
| Meilisearch result window | 20,000 hits (`maxTotalHits`) |
| PostgreSQL fallback query window | 1,000 full-text matches, 2,000 tag rows scanned, 1,000 candidates for relevance sort |
| Facet values per dimension | 30 returned, 100 indexed in Meilisearch |
| Checkout rate | 10 per minute per user or guest identity |
| Auth endpoints | 10 logins and 10 registrations per minute per IP |
| Password reset / change | 5 forgot per 15 min/IP, 5 change per 15 min, 10 reset per 15 min/IP |
| Email verification | 20 verify per 15 min/IP, 3 resend per user per 15 min |
| Grade agent (`/api/agent`) | 20 messages per minute per IP; 5 demo orders per 5 minutes per account |
| Legacy assistant (`/api/assistant`) | 30 messages per minute per IP |
| Cart line quantity | 10 units per line |
| Image upload | 8 MB, JPEG/PNG/WebP/AVIF only |
| Worker | concurrency 5, limiter 100 jobs/second (both configurable) |
| Outbox relay | 50 events per 10 seconds per relay job |
| Reservation sweeper | 100 orders per minute |
| Access token / refresh token | 15 minutes / 30 days |
| Checkout idempotency retention | 24 hours |

## Project structure

```text
src/app/                 App Router pages, route handlers, API, admin
src/components/          Storefront, admin and UI primitives
src/lib/auth/            Password, tokens, OAuth, sessions, RBAC
src/lib/services/        Cart, checkout, orders, inventory, products, search, admin
src/lib/queue/           BullMQ client and processors
src/lib/search/          Meilisearch adapter and query builders
src/lib/ai/grade/        Grade identity, system prompt, tool schemas/executor, Ollama plan loop, embeddings
src/lib/ai/              Legacy deterministic assistant (parser, catalog ranking, order grounding, LLM adapter)
src/lib/search/          Meilisearch adapter, multi-category query parser, pgvector hybrid search
src/lib/policies/        Policy markdown loader, retrieval and excerpts
src/lib/storage/         S3 presign, object I/O, optional Supabase Storage adapter
content/policies/        Customer-facing policy documents (markdown)
src/instrumentation.ts   Sentry + OpenTelemetry bootstrap
src/lib/catalog/         Catalog schema/validator and source rules
src/worker/              Standalone worker entrypoint
data/catalog/            Committed 2,000-product catalog and README
prisma/                  Schema and SQL migrations (incl. pgvector + Grade)
scripts/                 Seed, catalog import, smoke, end-to-end
tests/                   Vitest unit tests
infra/                   LocalStack S3 bucket bootstrap
docs/                    Architecture, Assistant, Catalog, Migration, Security, Runbook, API
```

## Audit platform monorepo

The privacy-first ShopGrade storefront auditing platform lives in [`platform/`](platform/README.md). It contains the shared 28-check audit engine, React UI kit and Storybook, standalone web app/PWA, Chrome and Firefox extension, CLI, Fastify + tRPC backend with Postgres or in-memory storage, Playwright E2E suite, Docker/Compose deployment files and documentation.

```bash
cd platform
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm e2e
```

Platform changes on `main` are verified by `.github/workflows/platform-ci.yml`. See [platform/README.md](platform/README.md) for architecture, API, CLI, privacy, security and runbook docs.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — monorepo layout, schema, RAG pipeline, agent tools, Google Auth flow
- [Grade agent and policy library](docs/ASSISTANT.md)
- [Catalog data and import path](docs/CATALOG.md)
- [Migration plan: simulated to real](docs/MIGRATION.md)
- [Security](docs/SECURITY.md)
- [Runbook](docs/RUNBOOK.md)
- [API reference](docs/API.md)

## Known gaps before a real launch

- No MFA yet; email verification is recorded on the account but not enforced as a checkout gate. Password-reset and verification emails need `RESEND_API_KEY` to actually deliver (jobs are logged and skipped without it).
- No authoritative supplier catalog importer/exporter is implemented. `DEMO` listings come from the deterministic fashion catalog generator and include demo ratings/review counts; supplier-authoritative `SUPPLIER` data is still required before real listings or a production launch (see [docs/MIGRATION.md](docs/MIGRATION.md)).
- Tax is currently a fixed 18% estimate; product tax classes, jurisdiction rules and tax-provider integration are not implemented.
- Shipping cost/ETA come from the deterministic `ShippingRule` table (metro/rest/remote) and Grade's `estimate_shipping` tool; live carrier rate/tracking integration is not implemented, and policy timelines are illustrative learning assumptions, not carrier SLAs.
- Returns, exchanges, cancellations and refunds are illustrative policy explanations; Grade cannot execute them and no self-service RMA workflow exists. Full-refund webhooks restock inventory without confirming physical return or inspection; do not rely on this behavior for returned goods until a returns workflow exists.
- Cash on Delivery payment collection is marked pending at confirmation and is not reconciled automatically with a courier remittance feed.
- Grade's deterministic planner and tool loop always work; the optional chat provider (Ollama by default, or OpenRouter/NVIDIA NIM with `AGENT_PROVIDER` and a server-side key) only plans public catalog/shipping calls and its final wording is rejected if it invents amounts or order numbers. Account-scoped order tools (`place_demo_order`, `get_order_status`, `list_user_orders`) are never offered to a model. On CPU-only hosts Ollama chat planning can be slow (set `AGENT_LLM_ENABLED=false` or use a GPU). Unusual phrasing may fall back to generic help.
- Product ratings and review counts on demo listings are demo fields and are not backed by a review system.
- Demo orders (`DEMO_PLACED`) collect no payment and create no real shipment. Checkout reserves and consumes demo inventory transactionally; Grade confirmation is separately bounded to demo listings. No live catalog or order history is touched by the evaluation.
- Categories are seeded; the admin API exposes category options but no category CRUD.
- Rate limits are per API instance IP key; put a trusted proxy/WAF in front and verify `x-forwarded-for` handling before relying on them at scale.
- Search sync is eventually consistent through BullMQ/Cron. PostgreSQL is the source of truth; rebuild Meilisearch after downtime.
- Automated CI integration creates its own demo fixtures; those fixtures are not commercial catalog data.
