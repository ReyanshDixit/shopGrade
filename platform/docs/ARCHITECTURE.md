# Architecture

ShopGrade is a pnpm workspace orchestrated by Turborepo. Everything that produces a score or a report depends on `@shopgrade/core`, so the extension, web app, CLI and tests share one implementation of detection, checks and scoring.

## Packages

| Package | Runtime | Responsibility |
| --- | --- | --- |
| `@shopgrade/core` | Browser and Node | HTML snapshot parsing (`htmlparser2` based), Shopify and app/tracker detection, 28 checks, weighted scoring, URL and header sanitisation, DOM mutation tracker, AI review payload and request client, report formatting, shared types. |
| `@shopgrade/ui` | Browser | Accessible React components (`Button`, `Card`, `Badge`, `CheckCard`, `ScoreRing`, `CategoryBars`, `ReportView`, `ConsentBanner`, form fields) and design tokens in `src/styles.css`. Storybook stories document states. |
| `@shopgrade/web` | Browser (Vite) | Hash-routed SPA (`#/`, `#/app`, `#/report/:id`, `#/privacy`, `#/terms`) and PWA. Service worker caches the app shell only; API responses are never cached. Local history uses IndexedDB with a localStorage fallback. |
| `@shopgrade/extension` | Browser (MV3) | Content script collects HTML plus a live probe (navigation timing, LCP, CLS, long tasks, resource entries) and mutation counts. Background service worker runs the audit and saves to `storage.local`. Popup starts audits and lists history; report page renders a saved report. Built twice for Chrome and Firefox. |
| `@shopgrade/backend` | Node 22 | Fastify HTTP server exposing `/health`, `/trpc/*`, the URL proxy, public share/report routes, analytics events, mock upgrade and billing webhook. Selects Postgres or in-memory repository at boot. |
| `shopgrade` (CLI) | Node 22 | Argument parser, direct or proxied fetcher, audit runner, human/JSON/Markdown output, exit-code gates. |
| `@shopgrade/e2e` | Node 22 + Chromium | Playwright specs and a mock storefront server used by `pnpm e2e`. |

## Data flow

```text
                    +-----------------------------+
  storefront HTML ->|  snapshotFromHtml (core)    |--+
  live probe ------>|  probe merged into checks   |  |
                    +-----------------------------+  v
                                             +--------------------+
                                             |  runAllChecks      |
                                             |  perf / seo /      |
                                             |  shopify / trust   |
                                             +---------+----------+
                                                       v
                                             +--------------------+
                                             |  buildScoreSummary |
                                             |  overall, grade,   |
                                             |  confidence        |
                                             +---------+----------+
                                                       v
                                             +--------------------+
                                             |  AuditReport       |
                                             |  schema v1         |
                                             +----+-----+----+----+
                                                  |     |    |
                     +----------------------------+     |    +-------------------------+
                     v                                  v                              v
          Web: IndexedDB + UI                  Extension: storage.local            CLI: stdout/file
                     |                                  |
                     +-------- optional sync ----------+
                                        |
                                        v
                    Backend: workspace.audits.record -> Postgres / memory
                             share links, annotations, AI review, billing
```

### Inputs

The core accepts an `AuditInput` (`html`, optional `url`, headers/probe) and an `AuditOptions` (`mode`, `now`, `id`). Surfaces differ only in how they capture HTML and probe metrics:

- **Sample** (`mode: "web"` or `"live"` with bundled probe): a fixed storefront fixture in `packages/web/src/lib/sample.ts`.
- **Snapshot** (`mode: "snapshot"`): pasted or uploaded HTML up to 5 MB. No network call.
- **Live URL** (`mode: "live"`): the web app (through the backend proxy) or CLI fetches the HTML; the web app measures LCP/CLS with `PerformanceObserver` in the browser, the CLI uses only snapshot/HTTP signals.
- **Extension** (`mode: "extension"`): content script reads the current DOM, resource entries, layout shifts, long tasks and DOM mutation batches; the background worker calls `auditHtml` with that probe.

### Snapshot and detection

`snapshotFromHtml` extracts metadata, headings, JSON-LD blocks, images, scripts, stylesheets, links, forms, social meta, hreflang, Shopify signals (CDN hosts, `Shopify.theme`, sections, `Shopify.routes`, customer privacy API, web pixels), installed apps and third-party trackers. It is defensive about malformed markup and caps output sizes.

### Checks and scoring

- Each check returns an `AuditCheckResult` with `status`, `score` (0-100 or `null` when skipped), `weight`, `impact`, `summary`, `recommendation` and `evidence`.
- `statusFromScore` maps 85+ to pass, 65+ to warn, below 65 to fail.
- Category weights: performance 0.35, SEO and content 0.30, Shopify hygiene 0.20, trust and privacy 0.15.
- A category with no evaluated checks is skipped and excluded from the overall weighted average. `confidence` is evaluated weight divided by total weight across all checks.
- `gradeFromScore`: A >= 90, B >= 80, C >= 65, D >= 50, F otherwise.
- IDs of manually recorded reports are deterministic (`aud_` + FNV-1a of redacted URL, start time and HTML byte length) unless the caller supplies one.

### Report shape

`AuditReport` includes `schemaVersion`, `engineVersion`, `id`, redacted `url` and `host`, `mode`, timestamps, `durationMs`, `score` (overall, grade, confidence, category breakdown), `summary` counts, `checks`, `metrics`, `criticalFindings`, optional `aiReview`, and `shopify` detection. Reports never contain raw HTML.

## Storage

### Web app

- IndexedDB database `shopgrade-web`, object store `audits`, keyed by report id. Falls back to localStorage key `shopgrade:fallback:audits` when IndexedDB is unavailable. Capped at 100 records in fallback mode.
- localStorage keys: `shopgrade:consent:v1`, `shopgrade:backend:v1`, `shopgrade:workspace:v1`, `shopgrade:sync:v1`, `shopgrade:ai-config:v1`, `shopgrade:author:v1`.
- sessionStorage keys: `shopgrade:ai-key:v1` (AI API key for the current tab only), `shopgrade:flash` (transient notice).
- When sync is enabled and a backend and workspace are configured, new reports are also sent to `audits.record`. Local history remains the source for offline use.

### Extension

- `shopgrade:meta` records storage version 2, migration timestamp and legacy keys encountered.
- `shopgrade:audits` indexes summaries (newest first, capped at 50); `shopgrade:report:<id>` stores each full report.
- `migrateLegacyStorage` imports audits from legacy v1 keys (`audits`, `shopgrade_audits`, `sg_history`, `lastAudit`, `shopgrade_last_audit` and root score/url/issues keys), preserves original keys, and never throws on malformed legacy values.

### Backend

`Repository` has two implementations:

- `MemoryRepository` when `DATABASE_URL` is unset. Data is lost on restart; used for local development and tests.
- `PostgresRepository` when `DATABASE_URL` is set. `init()` runs an idempotent `CREATE TABLE IF NOT EXISTS` schema for `sg_workspaces`, `sg_audits`, `sg_shares`, `sg_usage` and `sg_annotations`. No external migration tool is required.

## Backend request pipeline

1. Fastify parses JSON while keeping the raw body string (needed for Stripe signature verification).
2. CORS allows configured `WEB_ORIGIN` values (comma-separated, `*` for any) and browser extension origins (`chrome-extension://`, `moz-extension://`, `safari-web-extension://`); requests without an `Origin` header are allowed for server-to-server use.
3. `/trpc/*` is bridged to a tRPC fetch adapter with a single app context (`config`, `repo`, `billing`, `telemetry`, `now`, `generateId`, optional `fetchImpl`).
4. Errors map to `{ error: { code, message } }`. 5xx messages are masked in production.
5. Logs redact `authorization`, `cookie` and `x-workspace-id` headers. `trustProxy` is enabled for reverse-proxy deployments.

### URL proxy

`fetchStoreHtml` validates the URL (http/https only, no credentials, ports 80/443), rejects local hostnames, resolves DNS through a guarded lookup that rejects private, loopback, link-local, CGNAT, multicast, documentation and reserved IPv4/IPv6 ranges (including IPv4-mapped IPv6), pins the resolved address for the connection, follows up to 5 redirects with the same checks, enforces timeout (default 12s), size cap (default 3 MB) and HTML content type, handles gzip/deflate/br, and returns sanitised response headers. `ALLOW_PRIVATE_PROXY=true` bypasses private-address blocks for local E2E only.

### Billing

`BillingProvider` abstracts mock and Stripe providers.

- Mock: `billing.checkout` returns a local URL; the web app calls `/api/billing/mock-upgrade` to switch plans without payment. Disabled when `BILLING_PROVIDER=stripe`.
- Stripe: `billing.checkout` creates a subscription Checkout Session with `client_reference_id` and metadata carrying the workspace id and plan; `billing.portal` creates a Billing Portal session; `/api/billing/webhook` verifies the `stripe-signature` HMAC with a timestamp tolerance before calling `applyBillingEvent`. `checkout.session.completed` activates the plan; `customer.subscription.updated` and `customer.subscription.deleted` sync active/canceled state and downgrade to free when inactive.

### Telemetry

`startTelemetry` initialises OpenTelemetry Node SDK only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set; otherwise every span, metric and counter is a no-op. Instruments: audit duration histogram, AI review duration histogram, report generation counter, proxy fetch duration histogram and request counter, and an anonymous product events counter incremented by `/api/analytics/events` with allow-listed labels only. `withSpan` wraps audit recording, AI review and proxy fetches.

## Web app

`App.tsx` reads the hash route via `parseRoute` and renders landing, app, report or legal pages. `resolveBackendBase` picks the backend URL from `?backend=` (query or hash), localStorage, `VITE_BACKEND_URL`, or empty (local-only). The service worker registers only in production when `?nosw`, `?backend` and `navigator.webdriver` are absent.

The consent banner stores the analytics choice in `shopgrade:consent:v1`. `sendProductEvent` returns early unless analytics is accepted and a backend is configured; events carry only allow-listed names and coarse labels.

## Extension build

`pnpm --filter @shopgrade/extension build` runs tsup for `background.js` and `content.js`, Vite for `popup.html` and `report.html`, then assembles `dist/chrome` and `dist/firefox` with the matching manifest and icons and verifies that every manifest-referenced file exists. Chrome uses a service worker background; Firefox uses an event page (`background.scripts`) with `browser_specific_settings.gecko` and `data_collection_permissions.required: ["none"]`.

## Design system

`packages/ui/src/styles.css` defines the `.sg-scope` token set: ivory (`#f7f5ef`), forest (`#0f3d2e`), moss (`#1f6f54`), lime (`#d7f26a`), sand accents, 12/18/28px radii, sans-serif display and body fonts, no italic text (`em`, `i`, `cite` are normalised), and 3px moss focus outlines. Buttons are borderless by default. Icons are generated by `scripts/generate-icons.py` with the Python standard library.

## Build outputs

| Output | Path |
| --- | --- |
| Core library | `packages/core/dist` |
| UI library | `packages/ui/dist` |
| Backend | `packages/backend/dist/server.js` and `dist/index.js` |
| CLI | `packages/cli/dist/cli.js` (bin `shopgrade`) |
| Web app | `packages/web/dist` |
| Extension | `packages/extension/dist/chrome`, `packages/extension/dist/firefox` |
| Storybook | `packages/ui/storybook-static` |
