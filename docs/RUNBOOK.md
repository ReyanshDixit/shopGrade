# ShopGrade runbook

Operational procedures for running ShopGrade in development, staging and production-like environments.

## 1. Local development

Prerequisites: Node.js 22 LTS (minimum 20.9), pnpm 12.3.4 (Corepack or global), Docker with Compose v2.

```bash
cp .env.example .env
openssl rand -base64 48   # paste into AUTH_SECRET in .env
pnpm install
docker compose up -d postgres redis meilisearch localstack
pnpm db:migrate
pnpm db:seed
pnpm dev                  # terminal 1: web on http://localhost:3000
pnpm worker               # terminal 2: BullMQ worker
```

Checks:

```bash
curl -s http://localhost:3000/api/health
pnpm smoke
pnpm e2e                  # needs web, worker and stripe-mock running; use a disposable DB
```

### Stripe in development

Real test mode:

```bash
stripe login
stripe listen --forward-to localhost:3000/api/payments/webhook/stripe
```

Put the printed `whsec_...` into `STRIPE_WEBHOOK_SECRET`, set a `sk_test_...` key in `STRIPE_SECRET_KEY`, leave `STRIPE_API_BASE` empty, and restart the web server.

Offline mode used by `pnpm e2e`:

```bash
docker run --rm -d --name shopgrade-stripe-mock -p 12111:12111 stripe/stripe-mock:v0.208.0
```

```dotenv
STRIPE_SECRET_KEY=sk_test_123
STRIPE_WEBHOOK_SECRET=whsec_local_test_secret
STRIPE_API_BASE=http://localhost:12111
```

`STRIPE_API_BASE` is a test-only override. Never set it in production.

### LocalStack S3

The `localstack` Compose service runs `infra/localstack-init.sh` on readiness, which creates bucket `shopgrade-media`, sets CORS for `http://localhost:3000` and `http://127.0.0.1:3000`, and applies a public-read bucket policy for local image delivery. Verify:

```bash
docker compose logs localstack | grep "media bucket"
docker exec shopgrade-localstack-1 awslocal s3 ls s3://shopgrade-media
```

If the init script fails, restart the service with `docker compose restart localstack` after checking the log.

## 2. Environment variables

All variables are validated in `src/lib/env.ts`. Missing optional integrations disable their feature explicitly.

| Variable | Required | Notes |
| --- | --- | --- |
| `APP_URL` | production | Public origin used for Stripe redirects, OAuth and same-origin checks |
| `DATABASE_URL` | yes | PostgreSQL connection string with `?schema=public` for Prisma |
| `AUTH_SECRET` | yes (prod) | Minimum 32 characters; signing key for Auth.js sessions and legacy access JWTs. Required in production (`getAuthSecret()` throws when missing) |
| `REDIS_URL` | recommended | Cache, rate limits, locks and BullMQ. Without it the app uses in-memory fallbacks and cannot enqueue jobs |
| `ACCESS_TOKEN_TTL_SECONDS` / `REFRESH_TOKEN_TTL_DAYS` | no | Defaults 900 / 30 |
| `MEILISEARCH_URL`, `MEILISEARCH_API_KEY`, `MEILISEARCH_INDEX` | recommended | Without them search uses the PostgreSQL fallback |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | for payments | Missing keys make checkout return `503` |
| `STRIPE_API_BASE` | never in prod | Local `stripe-mock` override |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | optional | Enable UPI checkout when key id + secret are set; webhook secret verifies `/api/payments/webhook/razorpay` |
| `PAYMENTS_COD_ENABLED` | no | Default `true`; set `false` to hide Cash on Delivery |
| `OLLAMA_BASE_URL`, `OLLAMA_EMBED_MODEL`, `OLLAMA_CHAT_MODEL`, `OLLAMA_TIMEOUT_MS`, `AGENT_LLM_ENABLED` | no | Local Ollama for Grade: `nomic-embed-text` embeddings (pgvector hybrid search) and optional chat tool planning (`qwen2.5:7b-instruct` default or `llama3.2:3b`). Leave `OLLAMA_BASE_URL` blank for deterministic Grade + lexical search |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TIMEOUT_MS` | no | Optional legacy policy/product reply rewriter; blank keeps deterministic replies |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_MEDIA_PUBLIC_BASE_URL` | no | Optional Supabase Storage adapter for media; overrides S3 when URL, service-role key and bucket are set |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | for Google login | Auth.js derives the redirect URI from the request origin: `http://localhost:3000/api/auth/callback/google` (dev) or `https://<domain>/api/auth/callback/google` (prod). Without both, the login page hides the Google button and `/api/auth/providers` returns `{}` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`, `S3_FORCE_PATH_STYLE`, `CDN_URL_PREFIX` | for media | Missing S3 config rejects image upload presign |
| `RESEND_API_KEY`, `EMAIL_FROM` | no | Without a key email jobs complete as skipped |
| `RATE_LIMIT_FAIL_CLOSED` | no | `true` rejects requests when Redis rate limiting errors instead of falling back to memory |
| `METRICS_TOKEN` | recommended | Bearer token for `/api/metrics`; unset means `404` in production |
| `LOG_LEVEL`, `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `SENTRY_DSN` | no | Observability exporters |
| `WORKER_CONCURRENCY`, `WORKER_RATE_LIMIT_MAX`, `WORKER_RATE_LIMIT_DURATION_MS` | no | Defaults 5, 100, 1000 |
| `RESERVATION_TTL_MINUTES`, `OUTBOX_POLL_INTERVAL_MS`, `RESERVATION_SWEEP_INTERVAL_MS` | no | Defaults 35, 10000, 60000 |
| `SEED_REFRESH`, `SEED_CLEANUP_LEGACY`, `SEED_DATASET_PATH`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_PASSWORD` | seed/catalog import only | Dev-only seed and catalog import controls (`SEED_DATASET_PATH` points at a committed fashion catalog JSON with the same schema) |

## 3. Production deployment checklist

1. Provision managed PostgreSQL 16, Redis 7 (`noeviction` or separate logical DBs for cache vs queues), Meilisearch 1.12+ with a master key, and an S3-compatible bucket with private access + CDN.
2. Set secrets through the platform secret manager. Do not ship `.env` into production images.
3. Put a TLS-terminating proxy/load balancer/WAF in front of web instances. Forward `Host`, `X-Forwarded-For` and `X-Forwarded-Host`; strip client-supplied forwarding headers at the edge.
4. Build and push images: `docker build --target web -t registry/shopgrade-web:<tag> .` and `docker build --target worker -t registry/shopgrade-worker:<tag> .`.
5. Run `prisma migrate deploy` as a release step before rolling web and worker.
6. Run at least two web replicas and one or more worker replicas. All replicas share the same Redis, Postgres and Meilisearch.
7. Configure Stripe webhook endpoint `https://<domain>/api/payments/webhook/stripe` for `checkout.session.completed`, `payment_intent.succeeded`, `checkout.session.expired`, `payment_intent.payment_failed`, `charge.refunded`. Copy the signing secret to `STRIPE_WEBHOOK_SECRET`. If UPI is enabled, configure the Razorpay webhook `https://<domain>/api/payments/webhook/razorpay` for `payment.captured` and `payment.failed` and set `RAZORPAY_WEBHOOK_SECRET`. Review whether `PAYMENTS_COD_ENABLED` should stay on for the launch.
8. Set `APP_URL` to the public HTTPS origin, `S3_PUBLIC_BASE_URL` or `CDN_URL_PREFIX` to the CDN origin.
9. Configure `METRICS_TOKEN` and scrape `/api/metrics` from Prometheus. Send OTLP traces to your collector and set `SENTRY_DSN`.
10. Run `pnpm search:reindex` once after the first deploy or after Meilisearch data loss.
11. Database needs the `pgvector` extension (`CREATE EXTENSION vector`, done by migration `20261231000000_grade_agent`); on managed Postgres ensure the extension is allowlisted before migrating. Run `pnpm catalog:embed` after seeding/importing so Grade's hybrid search has vectors.
12. Register the Google OAuth redirect URIs in Google Cloud Console: `http://localhost:3000/api/auth/callback/google` (dev) and `https://<domain>/api/auth/callback/google` (prod), then set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.

### Docker notes

- `docker compose up -d postgres redis meilisearch localstack` starts infrastructure only.
- `docker compose --profile full build && docker compose --profile full up -d` also starts web and worker. Migrations and seed are explicit one-off commands, not automatic.
- `.env` values containing `$` must be quoted or escaped for Compose interpolation. Prefer injecting secrets at deploy time.
- The web image contains the Next.js standalone server and the worker image runs `tsx src/worker/index.ts` directly from `node_modules/.bin`; both run as non-root. To run one-off tasks inside the worker image use `docker compose --profile full run --rm worker pnpm db:migrate` or `node_modules/.bin/prisma migrate deploy`.

## 4. Health and monitoring

- `GET /api/health/live`: process liveness, always `200` when the server is running.
- `GET /api/health`: readiness; checks PostgreSQL, Redis and Meilisearch and returns `503` with `status: "degraded"` if a dependency fails. Use a short timeout and cache the result at your probe layer if needed.
- `GET /api/metrics`: Prometheus counters and histograms for HTTP requests, durations, queue jobs, checkout, webhooks and rate limits.
- Worker logs are Pino JSON on stdout with queue, job ID, job name and duration. Failed jobs emit `job failed` warnings with attempt counts.

Suggested alerts:

| Alert | Signal |
| --- | --- |
| API 5xx rate | `http_requests_total{status=~"5.."}` ratio over 5 minutes |
| Checkout failures | 4xx/5xx on `/api/checkout` and `checkout_failures_total` if exported |
| Webhook failures | 5xx on `/api/payments/webhook/stripe`; Stripe dashboard delivery failures |
| Queue backlog | BullMQ waiting/active counts for `search-sync` and `image-processing` |
| Order paid but stock mismatch | Reconcile `InventoryReservation` rows stuck in `RESERVED` past expiry |
| Readiness degraded | `/api/health` non-200 for 2 minutes |

## 5. Common operations

### Rebuild search index

```bash
pnpm search:reindex
```

This scans all products in batches of 500, re-applies index settings and upserts active documents while deleting non-active ones. The PostgreSQL fallback keeps search working while Meilisearch is unavailable.

### Run migrations

```bash
pnpm db:migrate
```

Migrations are forward-only SQL files under `prisma/migrations`. For production, follow expand/contract in `docs/ARCHITECTURE.md`.

### Seed / reseed

`pnpm db:seed` is idempotent: it upserts demo users and addresses, seeds the three `ShippingRule` rows, then imports the committed 2,000-product catalog (`data/catalog/shopgrade-demo-catalog.json`) under deterministic ids (`sgc…`), upserts the 39-node category tree, refreshes non-order-referenced rows in place, removes stale rows (archiving order-referenced ones), cleans legacy `sgf*`/`sgc*`/`sgprod*` rows and empty legacy categories, purges Redis catalog/search/agent caches and resets the Meilisearch index. It does not seed any orders; order history starts empty and only shows real orders placed by that account. Run `pnpm catalog:embed` afterwards to backfill 768-dim Ollama embeddings. `pnpm catalog:import` runs the catalog part only (`--no-refresh` keeps existing rows and only adds missing ones; `--no-cleanup` skips stale/legacy cleanup). Both refuse production and non-local database hosts unless `SEED_ALLOW_REMOTE_DATABASE=true` is set. For a clean catalog, reset a disposable database. Never run the seed against production customer data.

### Stripe webhook retries

If the endpoint returns `500`, Stripe retries with the same event ID. The `WebhookEvent` row is inserted before processing; if processing fails the route returns `500` and the event is left in a failed state for inspection. To replay after a fix:

1. Inspect `WebhookEvent` for the event ID and status.
2. Delete or reset the failed row (only after confirming no side effects were committed) and resend the event from the Stripe dashboard, or use `stripe events resend <evt_id>`.

Payment/order/reservation state changes are transactional, so a crash either commits everything for that event or nothing.

### Stuck inventory reservations

- Reservations are released by the `reservation-expiry` repeatable job every 60 seconds (100 orders per run) and by `checkout.session.expired` webhooks.
- Inspect: `SELECT * FROM "InventoryReservation" WHERE status = 'RESERVED' AND "expiresAt" < NOW();`
- If the worker is down, orders remain in `PAYMENT_PENDING` and stock stays reserved until the worker resumes or a webhook cancels the order. Start the worker before manually editing rows.
- Never manually decrement `reserved` without also moving reservation rows to `RELEASED`/`EXPIRED` and recording an `OrderEvent`; otherwise future releases will double-decrement.

### Meilisearch or Redis outage

- Meilisearch down: search automatically falls back to PostgreSQL; the readiness check goes degraded. Restart Meilisearch and run `pnpm search:reindex`.
- Redis down: cache falls back to in-process memory; rate limits use in-memory buckets unless `RATE_LIMIT_FAIL_CLOSED=true`; new jobs cannot be enqueued, so search sync, image processing and email notifications pause. Storefront browsing and checkout (except async notifications) continue. Restart Redis, then verify the worker reconnects and process any failed image jobs.

### Rotating secrets

- `AUTH_SECRET`: rotating invalidates all Auth.js sessions and legacy access tokens; password users can still refresh while refresh tokens remain valid, Google users must sign in again. Schedule during low traffic or force re-login.
- Stripe keys: update `STRIPE_SECRET_KEY`, roll web pods; update webhook secret in Stripe dashboard and env together.
- S3 keys / DB password: rotate in the secret manager and restart web and worker.

## 6. Backup and recovery

- PostgreSQL: daily automated backups plus WAL/PITR if available. Restore drill quarterly. The database is the source of truth for orders, stock and payments.
- Redis: queues and caches are rebuildable, but a Redis loss drops in-flight jobs (image processing, search sync, outbox relay). Outbox rows remain `PENDING`/`FAILED` in PostgreSQL; re-enqueueing or re-running the relay publishes unsent notifications. Re-run `pnpm search:reindex` after Redis loss if search drift is possible.
- S3: enable versioning or cross-region replication for product media. Originals for failed image jobs remain in the bucket.
- Secrets: stored in the platform secret manager, not in git.

## 7. Incident playbook

1. Check `/api/health/live`, `/api/health`, web logs (`"level":"error"`), worker logs and `docker compose ps` / orchestrator pod status.
2. Confirm whether the failure is web-only, worker-only or shared infrastructure (Postgres/Redis/Meilisearch/Stripe).
3. For payment discrepancies, compare `Order`, `Payment`, `InventoryReservation` and `WebhookEvent` for the order ID; use the Stripe dashboard as the external source of truth for payment intent status.
4. Roll back application images if a deploy caused the incident; database migrations are forward-only so prefer roll-forward fixes.
5. Record timeline, affected orders and remediation in the incident log.

## 8. CI

`.github/workflows/ci.yml` has two jobs:

- `verify`: install with lockfile, `prisma validate`, typecheck, lint, unit tests, build.
- `integration`: starts Postgres, Redis, Meilisearch and LocalStack via Compose, waits for health, runs migrations and a 400-product seed, builds and starts web + worker, runs `pnpm smoke`, always tears down volumes and dumps logs on failure.

The integration job does not run `pnpm e2e` because it requires stripe-mock; run it locally against a disposable database.

## 9. Optional integrations

### Grade, Ollama and policies

- Policy documents live in `content/policies/*.md`; editing them requires a rebuild/redeploy because they are bundled with the app. `/policies`, `/policies/<slug>`, `/sitemap.xml` and `/robots.txt` are generated from the app.
- Grade works with no AI configuration. To enable pgvector hybrid search and Ollama tool planning:
  ```bash
  ollama pull nomic-embed-text
  ollama pull qwen2.5:7b-instruct   # or llama3.2:3b on smaller machines
  # .env: OLLAMA_BASE_URL=http://localhost:11434, OLLAMA_CHAT_MODEL=..., AGENT_LLM_ENABLED=true
  pnpm catalog:embed
  ```
  Restart web afterwards; embeddings and hybrid search work as soon as `OLLAMA_BASE_URL` is set, even with `AGENT_LLM_ENABLED=false`.
- Check logs for `Grade Ollama chat failed; using deterministic tool loop` (timeout/HTTP failure → deterministic planner served the same tool results) or `Grade chat reply failed grounding validation` (invented amount/order number → deterministic reply). On CPU-only hosts chat planning can take tens of seconds; set `AGENT_LLM_ENABLED=false` for fast grounded responses or use a GPU.
- Order placement and order status come only from the signed-in session (`place_demo_order`, `get_order_status`); guests get a sign-in action. Demo orders (`DEMO_PLACED`) write no `Payment` row and can be cancelled by an admin like other unpaid orders.
- After any catalog import or admin product edit, run `pnpm catalog:embed` (content-hash incremental) so new/changed products get vectors; without a vector they still appear via the lexical fallback.
- Legacy reply rewriting is still available via `AI_BASE_URL`, `AI_MODEL` and (if required) `AI_API_KEY`; check for `AI provider request failed; using deterministic reply`.

### Supabase storage

- To switch media storage from S3/LocalStack to Supabase, create a bucket (public read recommended for derivative URLs) and set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` and optionally `SUPABASE_MEDIA_PUBLIC_BASE_URL`. Restart web and worker.
- New uploads go through Supabase signed upload URLs. Existing `ProductImage` rows keep their stored `url`/`cdnKey`; re-run `pnpm catalog:import` or re-upload if you need existing images on the new bucket.
- Remove `SUPABASE_URL` (or the service-role key) to fall back to S3-compatible storage without code changes.

### UPI and Cash on Delivery

- UPI requires Razorpay key id/secret; missing keys return `503` only for `paymentMethod: "upi"` and the checkout UI hides UPI.
- COD orders confirm immediately as `PROCESSING` with payment status `PENDING`. Collection/remittance reconciliation is manual; see the known gaps in the README.
