# shopGrade

A Next.js e-commerce application built with TypeScript, PostgreSQL, Prisma, Redis, BullMQ, Meilisearch and Stripe. It includes a storefront, admin dashboard, inventory reservations, payment webhooks, faceted search, OAuth/OIDC, media processing and observability. It is not production-ready catalog or fulfillment data: authoritative supplier data, tax rules, shipping operations and returns workflows still need to be supplied and configured.

## What is included

- **Storefront**: home page, faceted catalog, product detail, guest cart, cart merge on login/register, checkout, account order history, privacy, terms and cookie consent.
- **Admin dashboard**: revenue/order metrics, order search and fulfilment transitions, product list/create/edit, and presigned multi-image upload with async processing.
- **Identity**: email/password with Argon2id, JWT access cookies, opaque rotating refresh cookies with reuse detection, Google OIDC with PKCE + signed state, RBAC for `CUSTOMER`, `SELLER` and `ADMIN`.
- **Inventory**: row-level conditional SQL reservations, reservation lifecycle, expiry sweeper, cancel/release, consume on verified payment, restock on full refund.
- **Payments**: Stripe hosted Checkout, raw-body webhook signature verification, `WebhookEvent` deduplication, checkout idempotency keys, automatic refund for late payments on cancelled orders.
- **Search**: Meilisearch primary with facets/sort/typeahead; automatic PostgreSQL full-text + trigram fallback.
- **Media**: S3-compatible presigned uploads, sharp processing into 320/640/1280 px AVIF and WebP variants, CDN-ready public URLs.
- **Reliability**: BullMQ worker queues for email, search sync, image processing, outbox relay and reservation expiry; Redis cache-aside with in-process fallback.
- **Observability**: Pino structured logs with request IDs, Prometheus metrics, OpenTelemetry OTLP traces and Sentry exception capture.
- **Security**: strict security headers/CSP, same-origin mutation checks, Redis/memory sliding-window rate limits, Zod validation, audit logs, httpOnly cookies.
- **Demo seed**: deterministic synthetic listings for local UI/testing only. Product names, brands, descriptions, prices, compare-at prices, stock, ratings and images are not supplier data and must not be offered for sale.

## Stack

| Layer | Choice |
| --- | --- |
| Web | Next.js 15.5.7, React 19.1.1, TypeScript 5.9.3, Tailwind CSS 4.1.17, Radix UI, TanStack Query 5, Zod 3 |
| Data | PostgreSQL 16, Prisma 6.19.0 |
| Cache / queues | Redis 7, BullMQ 5.65.1, ioredis 5 |
| Search | Meilisearch 1.12, PostgreSQL full-text fallback |
| Payments | Stripe Node SDK 18.5.0, hosted Checkout, signed webhooks |
| Media | S3 API (LocalStack S3 for local dev, any S3-compatible store in production), sharp 0.35.6 |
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
pnpm db:seed # local demo data only; the seed refuses production and remote databases by default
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

Override seed passwords with `SEED_ADMIN_PASSWORD` and `SEED_DEMO_PASSWORD` before running the seed. The deterministic seed creates synthetic demo rows; it does not represent real products, prices, stock or customer ratings. Use `SEED_PRODUCTS=400` for a faster local run; catalog generation is skipped when products already exist unless `SEED_FORCE=true`. The seed blocks `NODE_ENV=production` and non-local database hosts unless `SEED_ALLOW_REMOTE_DATABASE=true` is explicitly set for an intentional non-production demo database.

Do not import or publish actual listings until an authoritative supplier catalog/feed is provided. See [Catalog data and import path](docs/CATALOG.md).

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
| `pnpm db:seed` | Seed local demo users, categories and synthetic catalog data |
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
- Google OIDC: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`.
- Storage: `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`, `S3_FORCE_PATH_STYLE`, optional `CDN_URL_PREFIX`.
- Email: `RESEND_API_KEY`, `EMAIL_FROM`. Without a key, email jobs complete as skipped.
- Observability: `LOG_LEVEL`, `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `SENTRY_DSN`, `METRICS_TOKEN`.
- Worker: `WORKER_CONCURRENCY`, `WORKER_RATE_LIMIT_MAX`, `WORKER_RATE_LIMIT_DURATION_MS`, `RESERVATION_TTL_MINUTES`, `OUTBOX_POLL_INTERVAL_MS`, `RESERVATION_SWEEP_INTERVAL_MS`.
- Rate limit: `RATE_LIMIT_FAIL_CLOSED=true` makes Redis errors reject requests instead of using the in-memory fallback.

Optional integrations degrade explicitly: missing Stripe keys return 503 on checkout, missing S3 rejects uploads, missing Redis uses in-process cache/rate limits and skips queue enqueue paths, missing Meilisearch uses PostgreSQL search. Production still requires `DATABASE_URL` and `AUTH_SECRET`.

## Verification

Run `pnpm test`, `pnpm exec tsc --noEmit` and `pnpm lint` for unit and static checks. Integration and end-to-end flows require local disposable services and a disposable database; never run them against production or non-disposable data.

Run `pnpm e2e` only against a disposable database. It creates users, products, orders and stock movements.

## Capacity budgets

These are deliberate caps, not unlimited capacity claims. Raise them only with load tests.

| Budget | Default |
| --- | --- |
| Demo seed catalog | Up to 12,000 synthetic products; not real product or inventory data |
| Meilisearch result window | 20,000 hits (`maxTotalHits`) |
| PostgreSQL fallback query window | 1,000 full-text matches, 2,000 tag rows scanned, 1,000 candidates for relevance sort |
| Facet values per dimension | 30 returned, 100 indexed in Meilisearch |
| Checkout rate | 10 per minute per user |
| Auth endpoints | 10 logins and 10 registrations per minute per IP |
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
src/lib/storage/         S3 presign, object I/O, keys
src/instrumentation.ts   Sentry + OpenTelemetry bootstrap
src/worker/              Standalone worker entrypoint
prisma/                  Schema and SQL migration
scripts/                 Seed, smoke, end-to-end
tests/                   Vitest unit tests
infra/                   LocalStack S3 bucket bootstrap
docs/                    Architecture, security, runbook, API reference
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Catalog data and import path](docs/CATALOG.md)
- [Security](docs/SECURITY.md)
- [Runbook](docs/RUNBOOK.md)
- [API reference](docs/API.md)

## Known gaps before a real launch

- No password reset, email verification enforcement, MFA or account deletion UI yet.
- No authoritative catalog importer/exporter is implemented; supplier data is required before listing real products.
- Tax is currently a fixed 18% estimate; product tax classes, jurisdiction rules and tax-provider integration are not implemented.
- Shipping carrier integration, delivery commitments and a returns/RMA workflow are not implemented.
- Product ratings are not backed by a review system.
- Categories are seeded; the admin API exposes category options but no category CRUD.
- Rate limits are per API instance IP key; put a trusted proxy/WAF in front and verify `x-forwarded-for` handling before relying on them at scale.
- Search sync is eventually consistent through BullMQ/Cron. PostgreSQL is the source of truth; rebuild Meilisearch after downtime.
- Automated CI integration uses generated demo fixtures; those fixtures are not commercial catalog data.
