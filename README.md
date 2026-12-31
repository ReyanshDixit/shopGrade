# ShopGrade

A Next.js e-commerce application built with TypeScript, PostgreSQL, Prisma, Redis, BullMQ, Meilisearch, Stripe and optional Razorpay, AI and Supabase integrations. It includes a storefront with a grounded shopping assistant and policy library, admin dashboard, inventory reservations, guest and account checkout, payment webhooks, faceted search, OAuth/OIDC, media processing and observability. It is not production-ready catalog or fulfillment data: authoritative supplier data, tax rules, shipping operations and returns workflows still need to be supplied and configured.

## What is included

- **Storefront**: home page, faceted catalog, product detail, guest cart, cart merge on login/register, guest and account checkout, order confirmation, account order history, privacy, terms and cookie consent.
- **Shopping assistant**: `/assistant` page and floating widget that answer natural-language product, policy and order questions in English or Hinglish from live catalog rows, policy documents and the signed-in customer's own orders. Works without an AI key; an optional OpenAI-compatible or Ollama-style model only rewrites grounded reply text. See [Shopping assistant and policy library](docs/ASSISTANT.md).
- **Policy library**: 11 customer-facing policy documents (refund, cancellation, returns, shipping, payments, account, privacy, terms, warranty, cookies, FAQ) under `/policies`, with section excerpts cited by the assistant.
- **Admin dashboard**: revenue/order metrics, order search and fulfilment transitions, product list/create/edit, and presigned multi-image upload with async processing.
- **Identity**: email/password with Argon2id, JWT access cookies, opaque rotating refresh cookies with reuse detection, Google OIDC with PKCE + signed state, RBAC for `CUSTOMER`, `SELLER` and `ADMIN`. Self-service password reset, email verification, password change, saved addresses and customer account deletion are built in.
- **Inventory**: row-level conditional SQL reservations, reservation lifecycle, expiry sweeper, cancel/release, consume on verified payment, restock on full refund.
- **Payments**: card checkout through Stripe hosted Checkout, UPI through Razorpay Payment Links (optional keys), and Cash on Delivery without any provider keys. Raw-body webhook verification, `WebhookEvent` deduplication, checkout idempotency keys, guest confirmation tokens and automatic refund for late payments on cancelled orders.
- **Search**: Meilisearch primary with facets/sort/typeahead; automatic PostgreSQL full-text + trigram fallback.
- **Media**: S3-compatible presigned uploads, sharp processing into 320/640/1280 px AVIF and WebP variants, CDN-ready public URLs. An optional Supabase Storage adapter takes over presign/upload/download/public URLs when `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_STORAGE_BUCKET` are set; local S3 remains the default.
- **Reliability**: BullMQ worker queues for email, search sync, image processing, outbox relay and reservation expiry; Redis cache-aside with in-process fallback.
- **Observability**: Pino structured logs with request IDs, Prometheus metrics, OpenTelemetry OTLP traces and Sentry exception capture.
- **Security**: strict security headers/CSP, same-origin mutation checks, Redis/memory sliding-window rate limits, Zod validation, audit logs, httpOnly cookies.
- **Demo catalog**: 1,666 dataset-backed demo listings across 13 categories loaded from `data/catalog/shopgrade-demo-catalog.json`. Product names, brands, descriptions and imagery are real data from documented public datasets (Amazon Berkeley Objects, CC BY 4.0, and DummyJSON, MIT); prices, discounts, ratings, review counts, stock and badges are simulated deterministically in INR and clearly labelled as demo data. Not supplier-authoritative.

## Stack

| Layer | Choice |
| --- | --- |
| Web | Next.js 15.5.7, React 19.1.1, TypeScript 5.9.3, Tailwind CSS 4.1.17, Radix UI, TanStack Query 5, Zod 3 |
| Data | PostgreSQL 16, Prisma 6.19.0 |
| Cache / queues | Redis 7, BullMQ 5.65.1, ioredis 5 |
| Search | Meilisearch 1.12, PostgreSQL full-text fallback |
| Payments | Stripe Node SDK 18.5.0 (hosted Checkout), Razorpay Payment Links + webhooks (optional), Cash on Delivery |
| Media | S3 API (LocalStack S3 for local dev, any S3-compatible store in production), optional Supabase Storage REST adapter, sharp 0.35.6 |
| Assistant | Deterministic grounded engine in TypeScript; optional OpenAI-compatible or Ollama-style chat completions |
| Auth | `jose`, `@node-rs/argon2`, Google OIDC |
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
pnpm db:seed # local demo users + 1,666-product dataset catalog; refuses production and remote databases by default
pnpm dev
```

Start the worker in a second terminal:

```bash
pnpm worker
```

Open http://localhost:3000. The health endpoint is at `/api/health` and should report database, Redis and search as healthy.

The `.env.example` passwords are quoted because `#` starts an inline comment in dotenv files.

### Local demo accounts

These accounts and their default passwords exist only for local development. Do not expose a seeded deployment publicly.
| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@shopgrade.local` | `ShopGrade#2026` |
| Seller | `seller@shopgrade.local` | `ShopGrade#2026` |
| Customer | `customer@shopgrade.local` | `ShopGrade#2026` |

Override seed passwords with `SEED_ADMIN_PASSWORD` and `SEED_DEMO_PASSWORD` before running the seed. `pnpm db:seed` also imports/refreshes the 1,666-product dataset catalog, cleans legacy synthetic rows and resets the Meilisearch index; `pnpm catalog:import` refreshes only the catalog. Re-running is idempotent (order-referenced rows are updated in place). Use `SEED_REFRESH=false` / `SEED_CLEANUP_LEGACY=false` (or `--no-refresh` / `--no-cleanup` on `pnpm catalog:import`) to change refresh behaviour. The seed blocks `NODE_ENV=production` and non-local database hosts unless `SEED_ALLOW_REMOTE_DATABASE=true` is explicitly set for an intentional non-production demo database.

The demo catalog mixes real product information from public datasets with simulated commercial fields (price, discounts, ratings, stock, badges). Do not present it as supplier-authoritative or publish real listings until an authoritative supplier catalog/feed is provided. Dataset attribution, licensing (ABO CC BY 4.0 requires attribution and a change notice; DummyJSON is MIT) and the provenance rules are documented in [Catalog data and import path](docs/CATALOG.md) and `data/catalog/README.md`.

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

Checkout accepts `paymentMethod`: `card` (Stripe, default), `upi` (Razorpay Payment Link) or `cod` (Cash on Delivery).

- **Cash on Delivery** needs no provider keys and is on by default. Set `PAYMENTS_COD_ENABLED=false` to hide it. COD orders are confirmed immediately as `PROCESSING` with payment status `PENDING`, reserve/consume inventory and are limited to ₹500–₹50,000 order totals by policy.
- **UPI via Razorpay** activates when `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set. Point the Razorpay webhook to `https://<domain>/api/payments/webhook/razorpay` with `payment.captured` and `payment.failed` events and set `RAZORPAY_WEBHOOK_SECRET`.
- **Guest checkout** works for all methods. A guest receives a one-time `guestAccessToken` (stored hashed on the order and returned once) that unlocks `/checkout/confirmation?orderId=...&access=...`; signed-in customers see the order under `/account`.

## Shopping assistant and policies

Open `/assistant` (or the floating "Ask assistant" button) and ask in English or Hinglish, for example:

- "Show me a T-shirt in size M under ₹8,000 with good reviews"
- "Show size L instead" or "Show the highest rated options"
- "What is your refund timeline?"
- "Where is my last order?"

Products, prices, ratings, stock, cited policy sections and orders come from ShopGrade data. The assistant works fully without an AI key; when `AI_MODEL` plus `AI_BASE_URL`/`AI_API_KEY` are configured, the model may reword the deterministic reply but cannot add products, prices, policy facts or order details. Order intents are never sent to an external model. Policy documents live in `content/policies/` and are served at `/policies` and `/policies/<slug>` (`/privacy` and `/terms` redirect there). Full details, API contract and privacy rules: [docs/ASSISTANT.md](docs/ASSISTANT.md).

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Next.js dev server with Turbopack |
| `pnpm build` | Generate Prisma client and build production bundle |
| `pnpm start` | Start built server |
| `pnpm worker` | Start BullMQ workers and repeatable schedulers |
| `pnpm typecheck` | TypeScript strict check |
| `pnpm lint` | ESLint |
| `pnpm test` | Vitest unit tests |
| `pnpm prisma validate` | Validate Prisma schema |
| `pnpm db:migrate` | Apply committed migrations (`prisma migrate deploy`) |
| `pnpm db:seed` | Seed local demo users, import the dataset catalog and reset the search index |
| `pnpm catalog:import` | Refresh only the dataset-backed demo catalog and search index (`--no-refresh`, `--no-cleanup`) |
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
- Assistant AI (optional): `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TIMEOUT_MS`. Without them the deterministic grounded engine handles every request.
- Supabase (optional): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_MEDIA_PUBLIC_BASE_URL`. Used only for media storage when URL, service role key and bucket are present; Postgres/Prisma and local S3 remain the default.
- Google OIDC: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`.
- Storage: `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`, `S3_FORCE_PATH_STYLE`, optional `CDN_URL_PREFIX`. When Supabase storage is configured it replaces S3 for presign, upload, download and derivative public URLs; `CDN_URL_PREFIX` still wins for public URLs.
- Email: `RESEND_API_KEY`, `EMAIL_FROM`. Without a key, email jobs complete as skipped.
- Observability: `LOG_LEVEL`, `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `SENTRY_DSN`, `METRICS_TOKEN`.
- Worker: `WORKER_CONCURRENCY`, `WORKER_RATE_LIMIT_MAX`, `WORKER_RATE_LIMIT_DURATION_MS`, `RESERVATION_TTL_MINUTES`, `OUTBOX_POLL_INTERVAL_MS`, `RESERVATION_SWEEP_INTERVAL_MS`.
- Rate limit: `RATE_LIMIT_FAIL_CLOSED=true` makes Redis errors reject requests instead of using the in-memory fallback.

Optional integrations degrade explicitly: missing Stripe keys return 503 for card checkout, missing Razorpay keys return 503 for UPI, missing S3/Supabase storage rejects uploads, missing AI keys use the deterministic assistant, missing Redis uses in-process cache/rate limits and skips queue enqueue paths, missing Meilisearch uses PostgreSQL search, and password-reset/verification email is skipped (logged) without `RESEND_API_KEY`. Production still requires `DATABASE_URL` and `AUTH_SECRET`.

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
| Demo catalog | 1,666 dataset-backed products across 13 categories; real product info/images, simulated INR price, rating and stock |
| Meilisearch result window | 20,000 hits (`maxTotalHits`) |
| PostgreSQL fallback query window | 1,000 full-text matches, 2,000 tag rows scanned, 1,000 candidates for relevance sort |
| Facet values per dimension | 30 returned, 100 indexed in Meilisearch |
| Checkout rate | 10 per minute per user or guest identity |
| Auth endpoints | 10 logins and 10 registrations per minute per IP |
| Password reset / change | 5 forgot per 15 min/IP, 5 change per 15 min, 10 reset per 15 min/IP |
| Email verification | 20 verify per 15 min/IP, 3 resend per user per 15 min |
| Shopping assistant | 30 messages per minute per IP |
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
src/lib/ai/              Assistant parser, catalog ranking, order grounding, LLM adapter, service
src/lib/policies/        Policy markdown loader, retrieval and excerpts
src/lib/storage/         S3 presign, object I/O, optional Supabase Storage adapter
content/policies/        Customer-facing policy documents (markdown)
src/instrumentation.ts   Sentry + OpenTelemetry bootstrap
src/lib/catalog/         Provenance/purchasability rules and demo catalog simulation
src/worker/              Standalone worker entrypoint
data/catalog/            Committed demo catalog dataset and attribution README
prisma/                  Schema and SQL migration
scripts/                 Seed, catalog import, smoke, end-to-end
tests/                   Vitest unit tests
infra/                   LocalStack S3 bucket bootstrap
docs/                    Architecture, security, runbook, API reference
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

- [Architecture](docs/ARCHITECTURE.md)
- [Shopping assistant and policy library](docs/ASSISTANT.md)
- [Catalog data and import path](docs/CATALOG.md)
- [Security](docs/SECURITY.md)
- [Runbook](docs/RUNBOOK.md)
- [API reference](docs/API.md)

## Known gaps before a real launch

- No MFA yet; email verification is recorded on the account but not enforced as a checkout gate. Password-reset and verification emails need `RESEND_API_KEY` to actually deliver (jobs are logged and skipped without it).
- No authoritative supplier catalog importer/exporter is implemented. `DEMO` listings come from documented public datasets (ABO CC BY 4.0 + DummyJSON MIT) and use simulated INR prices, discounts, ratings and stock; supplier-authoritative `SUPPLIER` data is still required before real listings or a production launch, and ABO attribution/brand-rights review is required if the demo dataset is kept publicly.
- Tax is currently a fixed 18% estimate; product tax classes, jurisdiction rules and tax-provider integration are not implemented.
- Shipping carrier integration and delivery tracking are not implemented; policy timelines are published commitments, not carrier SLAs.
- Returns, exchanges, cancellations and refunds are described in the policy library and handled through support/account flows, but there is no self-service RMA workflow. Full-refund webhooks restock inventory without confirming physical return or inspection; do not rely on this behavior for returned goods until a returns workflow exists.
- Cash on Delivery payment collection is marked pending at confirmation and is not reconciled automatically with a courier remittance feed.
- The optional assistant LLM can reword grounded replies only; intent parsing is rule-based and may fall back to generic help for unusual phrasing.
- Product ratings and review counts on demo listings are simulated and are not backed by a review system.
- Categories are seeded; the admin API exposes category options but no category CRUD.
- Rate limits are per API instance IP key; put a trusted proxy/WAF in front and verify `x-forwarded-for` handling before relying on them at scale.
- Search sync is eventually consistent through BullMQ/Cron. PostgreSQL is the source of truth; rebuild Meilisearch after downtime.
- Automated CI integration creates its own demo fixtures; those fixtures are not commercial catalog data.
