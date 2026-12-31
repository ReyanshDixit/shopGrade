# ShopGrade

Privacy-first Shopify storefront auditing platform. ShopGrade inspects a storefront for performance, SEO and content, Shopify hygiene, and trust signals, then turns the result into a prioritized fix list you can read locally, export for CI, share with a client, or annotate with a team.

One audit engine ships in four surfaces: a browser extension for Chrome and Firefox, a standalone web app and PWA, a CLI, and a self-hostable backend that powers optional team workspaces.

- Local-first by default: the extension and web app run the audit engine in the browser and keep report history on the device.
- No shopper PII: reports store a redacted storefront URL, scores, findings and evidence. Query strings and fragments are removed before storage, sharing or AI review.
- Optional services stay optional: team sync, share links, AI review, Stripe billing and OpenTelemetry each turn on only when you configure them.
- One shared core: the extension, web app, CLI and backend all score with `@shopgrade/core`, so results are comparable across surfaces.

## Surface overview

| Surface | Where | What it does |
| --- | --- | --- |
| Extension | `packages/extension` | Manifest V3 extension for Chrome (`dist/chrome`) and Firefox (`dist/firefox`), packaged as store-ready zips. Audits the active storefront tab with live performance probes and the shared 40-check engine, saves a local history of up to 50 audits, and migrates legacy v1 storage in place. |
| Web app + PWA | `packages/web` | Landing page, audit workspace, report view, audit comparison page, legal pages and installable PWA shell. Runs sample, HTML snapshot and live URL audits, keeps local history in IndexedDB, optionally syncs to a backend workspace, and compares two local audits. Clean History API routes with legacy `#/` bookmarks redirected. |
| CLI | `packages/cli` | `shopgrade audit <url \| file \| ->`, `crawl <url>` and `compare <before> <after>` with human, JSON, Markdown, SARIF and JUnit output plus CI gates (`--min-score`, `--max-skip-ratio`, `--fail-on`, `--fail-on-regression`). Ships a composite GitHub Action. |
| Backend | `packages/backend` | Fastify + tRPC API for the URL proxy, workspaces, synced reports, annotations, members and roles, scoped hashed API keys, expiring share links, AI review proxy, usage plans, idempotent billing webhooks, in-memory rate limits and OpenTelemetry metrics. Uses Postgres (versioned migrations) or an in-memory repository. |
| Core engine | `packages/core` | Framework-agnostic parser, 40 checks, weighted scoring, audit comparison, URL redaction, DOM mutation tracking, AI prompt payload builder and report formatters. |
| UI kit | `packages/ui` | React components and design tokens (ivory, forest, moss, lime; borderless controls; 28px card radius; no italics) with Storybook stories. |
| E2E | `e2e` | Playwright tests that drive the built web app, backend and a mock storefront end to end, including legacy URL redirects and audit comparison. |

## Quick start

Requirements: Node.js 20.18+ (Node 22 is used in CI and Docker), pnpm 12.3.4, and optionally Docker for Postgres.

```bash
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

`pnpm dev` starts the backend on `http://localhost:4318` and the web app on `http://localhost:5173`. Without `DATABASE_URL` the backend uses an in-memory repository and logs a warning; the web app works without a backend for sample, snapshot and local history features.

To try the production build locally:

```bash
pnpm build
node packages/backend/dist/server.js
pnpm --filter @shopgrade/web preview
```

## Common commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Run backend and web dev servers in parallel. |
| `pnpm build` | Build every workspace package, the web app, the extension bundles and the CLI. |
| `pnpm typecheck` | Composite TypeScript build plus the E2E project typecheck. |
| `pnpm lint` | ESLint across the monorepo. |
| `pnpm test` | Vitest unit tests across core, backend, CLI and extension. |
| `pnpm e2e` | Build artifacts must exist first (`pnpm build`). Playwright starts the mock store, backend and built web preview, then runs four end-to-end flows. |
| `pnpm storybook` | UI kit Storybook on port 6006. |
| `pnpm build:storybook` | Static Storybook build. |
| `pnpm --filter @shopgrade/extension test` | Storage migration and manifest tests. |
| `node packages/cli/dist/cli.js audit https://store.example` | Run the built CLI (after `pnpm build`). See [docs/CLI.md](docs/CLI.md) for `crawl`, `compare` and SARIF/JUnit output. |

## Audit engine

The engine parses an HTML snapshot into a `StoreSnapshot`, optionally merges live browser probe metrics (LCP, CLS, long tasks, resource timing via the extension or web app), runs 40 checks, and produces a versioned `AuditReport` (schema version 1, engine 1.1.0, scoring version 2026.2). `compareReports` in `@shopgrade/core` diffs two reports by overall score, category score and per-check status for both the web app and CLI.

| Category | Weight | Checks |
| --- | --- | --- |
| Performance | 25% | LCP, CLS, TBT, page transfer weight, request count, render-blocking resources, image delivery, third-party budget |
| SEO | 20% | Page title, meta description, single H1, canonical URL, search indexability, JSON-LD structured data (Product schema validity), social share preview, image alt coverage, internal crawl links, document language |
| Content & links | 15% | Link destinations, descriptive link text, external and rel link hygiene, structured data coverage, social share image quality |
| Accessibility | 15% | Page language, meaningful image alt text, form control labels, heading hierarchy, landmarks and skip link, focus and ARIA basics, pinch zoom not blocked |
| Shopify hygiene | 15% | Shopify platform detection, theme identification, installed app budget, Shopify CDN preconnect, store and product schema completeness |
| Trust & privacy | 10% | HTTPS delivery, mixed content, consent management signal, advertising and analytics tracker budget, privacy and terms links |

Each check returns `pass`, `warn`, `fail` or `skip`, a 0-100 score, impact, evidence and a recommendation. Skipped checks are removed from the weighted denominator, and the report exposes `confidence` as the share of check weight that produced a real score. Grades: A >= 90, B >= 80, C >= 65, D >= 50, F below 50. Category scores below 85 warn and below 65 fail.

## Privacy model

- **Local-first history.** The web app stores reports in IndexedDB (`shopgrade-web` database, with a localStorage fallback). The extension stores summaries and reports in `storage.local` under versioned keys and migrates legacy v1 keys without deleting the originals.
- **Redacted URLs.** `redactUrl` strips credentials, query strings and fragments before a report is stored, shared or sent to an AI endpoint. Public share endpoints never return annotations or workspace internals.
- **No shopper PII.** Reports contain scores, detection signals, evidence excerpts and page-structure metrics, not raw HTML, form values, cookies or customer data.
- **Consent-gated extras.** AI review requires an explicit `aiConsent: true` per request and sends only the non-PII report payload. Anonymous product events are sent only after analytics opt-in and only with allow-listed event names and coarse labels; the backend keeps a counter, not profiles.
- **Safe URL proxy.** `/api/fetch-store` accepts only http(s) URLs, blocks credentials, non-standard ports, local hostnames, private/loopback/reserved IPv4 and IPv6 ranges and private DNS resolutions, caps response size, follows redirects under the same rules and never persists fetched HTML. `ALLOW_PRIVATE_PROXY=true` exists only for local E2E and must never be enabled in public production.

See [docs/PRIVACY.md](docs/PRIVACY.md) and [docs/SECURITY.md](docs/SECURITY.md) for the full models.

## Plans

Plan limits live in `packages/backend/src/plans.ts` and are enforced per workspace per UTC calendar month.

| Plan | Price | Audits / month | AI reviews / month | Seats | Share link expiry | White-label |
| --- | --- | --- | --- | --- | --- | --- |
| Free | $0 | 5 | 5 | 1 | 30 days | No |
| Pro | $19 | 100 | 100 | 3 | 90 days | No |
| Agency | $79 | 1,000 | 500 | 15 | 365 days | Yes |

`BILLING_PROVIDER=mock` is the default for development and evaluation: checkout returns a local URL and `/api/billing/mock-upgrade` changes the plan without payment. `BILLING_PROVIDER=stripe` enables real Checkout Sessions, the Billing Portal and signed webhooks (`checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`); replayed events are deduplicated by Stripe event id. Workspace members have roles (`owner`, `admin`, `member`) capped by the plan seat limit, and optional workspace-scoped API keys (`x-api-key`, hashed at rest, scoped `read`/`write`/`billing`/`admin`) can restrict access.

## Repository layout

```text
packages/
  core/        audit engine, checks, scoring, redaction, AI payload, report formatters
  ui/          React components, design tokens, Storybook
  web/         Vite React PWA: landing, audit app, report, legal pages
  extension/   Manifest V3 Chrome + Firefox extension
  backend/     Fastify + tRPC API, proxy, repositories, billing, telemetry
  cli/         shopgrade CLI
e2e/           Playwright specs, mock storefront, fixtures
docs/          architecture, API, CLI, privacy, security, runbook
scripts/       icon generation
.github/       CI workflow
```

## Configuration

Copy `.env.example` to `.env` and set only what you need. All variables are optional for local development. The backend loads the repository `.env` at startup (`pnpm dev` or `node packages/backend/dist/server.js`), and Vite reads `VITE_*` values from the same file; variables already set in the process environment take precedence over file values.

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT`, `HOST` | `4318`, `0.0.0.0` | Backend listen address. |
| `WEB_ORIGIN` | `http://localhost:5173` | Comma-separated CORS allowlist. Extension origins are always allowed. |
| `DATABASE_URL` | unset | Postgres connection string. When unset the backend uses an in-memory repository. |
| `ALLOW_PRIVATE_PROXY` | `false` | Local/E2E only. Never enable in public production. |
| `AI_PROVIDER`, `AI_ENDPOINT`, `AI_MODEL`, `AI_API_KEY`, `AI_TIMEOUT_MS` | disabled | Ollama or OpenAI-compatible endpoint for `ai.review`. |
| `BILLING_PROVIDER`, `STRIPE_*`, `BILLING_SUCCESS_URL`, `BILLING_CANCEL_URL` | `mock` | Stripe secret, webhook secret, price ids and clean `/app?billing=...` redirect URLs. |
| `RATE_LIMIT_ENABLED`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_TRPC_MAX`, `RATE_LIMIT_FETCH_STORE_MAX`, `RATE_LIMIT_WEBHOOK_MAX` | `true`, `60000`, `300`, `30`, `120` | In-memory per-process sliding-window limits for `/trpc`, `/api/fetch-store` and `/api/billing/webhook`. |
| `OTEL_*` | no-op | OTLP HTTP endpoint for traces and metrics. |
| `VITE_BACKEND_URL` | `http://localhost:4318` | Web app build-time backend default; `?backend=` overrides at runtime. |

## Docker Compose

```bash
docker compose up --build
```

- Web app: `http://localhost:8080` (static build served by nginx, built with `PUBLIC_BACKEND_URL`, default `http://localhost:4318`)
- Backend: `http://localhost:4318` (`/health` for readiness)
- Postgres: internal `postgres:5432`, persisted in the `shopgrade-postgres` volume

The Compose stack defaults to mock billing, no AI endpoint and no OTLP export. Compose-specific variables keep it working even when a development `.env` exists: `PUBLIC_WEB_ORIGIN` (default `http://localhost:8080`), `PUBLIC_BACKEND_URL` (web build arg), `COMPOSE_AI_ENDPOINT` (for example `http://host.docker.internal:11434` to reach Ollama on the host), `COMPOSE_OTEL_ENDPOINT`, `POSTGRES_PASSWORD`, `BILLING_PROVIDER=stripe` with `STRIPE_*`, `AI_MODEL` and `AI_API_KEY`. Put TLS and authentication for the backend behind a reverse proxy before exposing it publicly.
See [docs/RUNBOOK.md](docs/RUNBOOK.md) for production notes.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [CLI reference](docs/CLI.md)
- [Privacy model](docs/PRIVACY.md)
- [Security model](docs/SECURITY.md)
- [Runbook and operations](docs/RUNBOOK.md)
- [Contributing](CONTRIBUTING.md)

## License

MIT. See [LICENSE](LICENSE).
