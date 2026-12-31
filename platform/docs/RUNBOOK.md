# Runbook and operations

This runbook covers local development, verification, deployment, backups and common failure modes for the backend, web app, extension and CLI.

## Prerequisites

- Node.js 20.18+ (CI and Docker use Node 22)
- pnpm 12.3.4 (`corepack enable`)
- Docker (optional, for Postgres and the Compose stack)
- Chromium for Playwright (`pnpm --filter @shopgrade/e2e exec playwright install chromium`)

## Local development

```bash
pnpm install
cp .env.example .env
pnpm dev
```

- Web: `http://localhost:5173`
- Backend: `http://localhost:4318` (`GET /health`)
- The backend loads the repository `.env` at startup (`packages/backend/src/server.ts`) and Vite reads `VITE_*` values from the same file (`envDir` in `packages/web/vite.config.ts`). Shell or process environment variables override file values.
- Without `DATABASE_URL` the backend logs `Repository: in-memory (data is lost on restart)`.
- With Postgres: `docker run --name shopgrade-postgres -e POSTGRES_USER=shopgrade -e POSTGRES_PASSWORD=shopgrade -e POSTGRES_DB=shopgrade -p 5432:5432 -d postgres:17-alpine` and set `DATABASE_URL=postgres://shopgrade:shopgrade@localhost:5432/shopgrade`. The backend creates the `sg_*` tables on boot.
- The web app defaults to `http://localhost:4318`; override per browser with `?backend=http://host:port` on `/app` or via the in-app backend panel.

### Enabling optional features locally

- **AI review:** run Ollama (`ollama serve`, `ollama pull llama3.1:8b`) and set `AI_ENDPOINT=http://localhost:11434`, or set `AI_PROVIDER=openai`, `AI_ENDPOINT=https://api.openai.com/v1`, `AI_MODEL=gpt-4o-mini`, `AI_API_KEY=...`. The `ai.review` procedure requires `aiConsent: true`.
- **Stripe billing:** set `BILLING_PROVIDER=stripe`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_AGENCY` and forward webhooks with `stripe listen --forward-to localhost:4318/api/billing/webhook`. Register `checkout.session.completed`, `customer.subscription.updated` and `customer.subscription.deleted`.
- **Telemetry:** set `OTEL_EXPORTER_OTLP_ENDPOINT` to an OTLP/HTTP collector (for example `http://localhost:4318`). Leave empty to keep all instruments as no-ops.

## Verification

Run before every push (matches `.github/workflows/ci.yml`):

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm build:storybook
pnpm e2e
```

- `pnpm test` runs Vitest across `core`, `backend`, `cli` and `extension`.
- `pnpm e2e` starts the mock store on `127.0.0.1:4317`, the built backend on `4318` (in-memory, `ALLOW_PRIVATE_PROXY=true`, mock billing, no AI, no OTel) and `vite preview` on `4319`, then runs three specs: landing/consent/sample/legal, snapshot audit with local history and redacted export, and URL audit via the proxy with workspace sync, annotations and white-label sharing.
- `pnpm e2e` requires `pnpm build` first because it runs `packages/backend/dist/server.js` and `packages/web/dist`.

## Building release artifacts

```bash
pnpm build
```

| Artifact | Location | Notes |
| --- | --- | --- |
| Backend server | `packages/backend/dist/server.js` | Run with `node packages/backend/dist/server.js`. Needs production node_modules. |
| Web static site | `packages/web/dist` | Serve with any static host; relative base paths, hash routing, PWA manifest and `sw.js` at the root. |
| Chrome extension | `packages/extension/dist/chrome` | Load unpacked via `chrome://extensions` → Developer mode → Load unpacked, or zip for the Chrome Web Store. |
| Firefox extension | `packages/extension/dist/firefox` | Load temporary add-on via `about:debugging`, or package for AMO. |
| CLI | `packages/cli/dist/cli.js` | Bin `shopgrade`; publish or run with Node 22. |
| Storybook | `packages/ui/storybook-static` | Static site for the component library. |

Build the web app with `VITE_BACKEND_URL=https://api.example.com pnpm --filter @shopgrade/web build` to bake the default backend URL. Users can still override it with `?backend=`.

## Docker Compose

```bash
docker compose up --build -d
docker compose ps
curl -fsS http://localhost:4318/health
```

Services:

- `postgres`: `postgres:17-alpine`, database/user `shopgrade`, password from `POSTGRES_PASSWORD` (default `shopgrade`), data in volume `shopgrade-postgres`, health check `pg_isready`.
- `backend`: built from the `backend` target of `Dockerfile`. Waits for Postgres health, runs on `4318`, `NODE_ENV=production`, `ALLOW_PRIVATE_PROXY=false`, `WEB_ORIGIN` from `PUBLIC_WEB_ORIGIN` (default `http://localhost:8080`).
- `web`: nginx serving the static web build, published on `8080`, with SPA fallback, gzip, long-lived caching for hashed assets, security headers and CSP. Built with `VITE_BACKEND_URL` from `PUBLIC_BACKEND_URL` (default `http://localhost:4318`).

Compose reads variables from your shell or a `.env` file in the repo root, but uses `PUBLIC_*` and `COMPOSE_*` names for container-specific values so a development `.env` (which points at `localhost:5173` and `localhost:4318` for OTLP) does not break the containers:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PUBLIC_WEB_ORIGIN` | `http://localhost:8080` | Public web origin for backend CORS and billing redirects. |
| `PUBLIC_BACKEND_URL` | `http://localhost:4318` | Public backend URL baked into the web build. |
| `POSTGRES_PASSWORD` | `shopgrade` | Postgres password; change for any shared deployment. |
| `COMPOSE_AI_ENDPOINT` | empty | AI endpoint reachable from inside the backend container, e.g. `http://host.docker.internal:11434` for host Ollama. `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY` are read as usual. |
| `COMPOSE_OTEL_ENDPOINT` | empty | OTLP/HTTP endpoint reachable from the backend container. |
| `BILLING_PROVIDER`, `STRIPE_*` | `mock`, empty | Set to `stripe` with keys and price ids to enable paid plans. |

Stop with `docker compose down` (keeps volume) or `docker compose down -v` (deletes data).

### Production notes

- Put TLS, authentication and edge rate limiting in front of the backend before exposing it. The backend has no accounts; workspace ids are bearer capabilities (optionally restricted per workspace with hashed API keys via `x-api-key`), and it has built-in in-memory rate limits that are per process.
- Web and backend origins are coupled at build time in Compose (`VITE_BACKEND_URL=http://localhost:4318`). For a real domain, set the build arg to your public API URL and set `WEB_ORIGIN` on the backend to your web origin.
- `BILLING_PROVIDER=mock` is the Compose default. Use `stripe` with real keys for paid plans.
- Scale the backend horizontally behind a load balancer; it keeps no session state, so any instance can serve any request. Postgres is the only shared state.
- Pin the Postgres volume and schedule backups.

## Database operations

- Schema creation is automatic and idempotent on boot (`sg_workspaces`, `sg_audits`, `sg_shares`, `sg_usage`, `sg_annotations`).
- Backup: `pg_dump "$DATABASE_URL" --format=custom --file=shopgrade-$(date +%F).dump`.
- Restore: `pg_restore --clean --if-exists --dbname "$DATABASE_URL" shopgrade-YYYY-MM-DD.dump`.
- Usage counters are keyed by workspace id and UTC `YYYY-MM`; deleting a row resets that month's counters.
- There is no automatic pruning of expired shares. To reclaim space, delete rows from `sg_shares` where `expires_at < now()`.

## Monitoring

- `GET /health` returns repository, billing provider and AI configuration.
- With `OTEL_EXPORTER_OTLP_ENDPOINT` set, the backend exports traces for `audits.record`, `ai.review` and `proxy.fetch_store`, histograms for audit duration, AI review duration, proxy fetch duration, and counters for report generation, proxy requests and anonymous product events.
- Recommended alerts: `/health` non-200 for 2 minutes, 5xx rate above 1%, proxy timeout rate spike, AI review error rate spike, Postgres connection failures at boot.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Backend logs `Repository: in-memory` | `DATABASE_URL` empty | Set `DATABASE_URL` or accept ephemeral data for local dev. |
| `CORS` errors in the browser | Web origin not in `WEB_ORIGIN` | Add the exact origin (scheme + host + port) to `WEB_ORIGIN` or use `*` for local experiments only. |
| URL audit returns `BLOCKED_ADDRESS` | Storefront resolves to private/loopback range, or you are testing localhost without the dev flag | Use a public URL, or set `ALLOW_PRIVATE_PROXY=true` only in local/E2E. |
| URL audit returns `NOT_HTML` or `HTML_TOO_LARGE` | Page is JSON/binary or exceeds 3 MB | Raise `PROXY_MAX_BYTES` (max 10 MB) or use snapshot mode. |
| `ai.review` returns `PRECONDITION_FAILED` | `AI_ENDPOINT` not set | Configure `AI_ENDPOINT` and restart the backend. |
| `ai.review` returns `BAD_GATEWAY` | Model endpoint unreachable, timed out or returned invalid JSON | Check Ollama/OpenAI is running, model name exists, increase `AI_TIMEOUT_MS`. |
| `billing.checkout` returns `BAD_GATEWAY` | Stripe key or price id wrong, or Stripe unreachable | Verify `STRIPE_*` values and Stripe dashboard. |
| Stripe webhook returns 400 | Wrong `STRIPE_WEBHOOK_SECRET`, stale timestamp or body was modified by a proxy | Use the raw body, check the secret and server clock. |
| `workspace.usage` says `auditsRemaining: 0` | Monthly plan limit reached | Upgrade via billing or wait for the next UTC month. |
| Share link 404 | Expired, rotated or mistyped token | Create a new share link; expiry is 30/90/365 days by plan. |
| `pnpm e2e` fails with ports in use | Ports 4317–4319 already bound | Stop the conflicting process; Playwright does not reuse existing servers. |
| CLI exit code 2 with a report printed | A CI gate (`--min-score`, `--max-skip-ratio`, `--fail-on`) failed | Expected gate behaviour; fix findings or adjust thresholds. |
| Extension audit says page unsupported | Chrome internal page, PDF viewer or non-http(s) tab | Open an `http(s)` storefront tab and reload it before auditing. |
| Legacy extension audits missing after upgrade | Migration ran earlier with different keys | Check `chrome.storage.local.get("shopgrade:meta")` for `migratedAt` and `originalLegacyKeys`; legacy keys are preserved. |
