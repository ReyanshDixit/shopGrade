# Privacy model

ShopGrade is built so that a storefront audit can happen entirely on your device. Optional network features exist, but each one is explicit, configurable and documented here. The in-app privacy policy (`#/privacy`) and terms (`#/terms`) are the user-facing versions of this document.

## What stays on your device

| Data | Where | Notes |
| --- | --- | --- |
| Audit reports and history | Web: IndexedDB `shopgrade-web` (localStorage fallback `shopgrade:fallback:audits`). Extension: `storage.local` keys `shopgrade:audits` and `shopgrade:report:<id>`. | Up to 100 reports in the web fallback, 50 audits in the extension. You can delete individual reports or clear history in the UI. |
| Consent choice | localStorage `shopgrade:consent:v1` | `{ analytics: boolean, decidedAt, version }`. |
| Backend URL, workspace id, sync toggle, AI endpoint/model, author name | localStorage (`shopgrade:backend:v1`, `shopgrade:workspace:v1`, `shopgrade:sync:v1`, `shopgrade:ai-config:v1`, `shopgrade:author:v1`) | Needed to remember your settings. |
| AI API key | sessionStorage `shopgrade:ai-key:v1` | Kept for the current tab only; never written to reports, localStorage or the workspace. |
| Transient notices | sessionStorage `shopgrade:flash` | Cleared after reading. |
| Service worker cache | Cache Storage `shopgrade-shell-v1` | App shell assets only (`index.html`, manifest, icons, hashed bundles). API, `/trpc/` and `/api/` responses are excluded. |

The extension asks for `storage`, `activeTab` and `scripting` plus host permissions for `http://*/*` and `https://*/*`. It only reads a page when you run an audit from the popup, using the active tab and the collector injected on demand. Firefox declares `data_collection_permissions.required: ["none"]`.

## What is in a report

An `AuditReport` contains:

- Redacted storefront URL (scheme, host, path only) and host name.
- Engine, schema and scoring versions, mode, timestamps, duration.
- Overall score, grade, confidence, category scores and check counts.
- Each check's id, category, title, status, score, weight, impact, summary, recommendation and structured evidence (for example title length, image counts, detected app names).
- Extracted metrics (LCP, CLS, TBT, HTML bytes, counts of scripts, images, apps, trackers, schema presence).
- Shopify detection: theme name/id/role, installed app names, tracker names, consent signals, CDN asset and section counts.
- Optional AI review text, provider, model and timestamp.

Reports never contain raw HTML, full page copy, form values, cookies, local storage dumps, shopper or customer data.

## What leaves your device, and when

| Action | Data sent | Destination | Trigger |
| --- | --- | --- | --- |
| Live URL audit | Storefront URL | Backend `/api/fetch-store` (or directly from CLI) | You run a URL audit. The backend does not persist fetched HTML. |
| Workspace sync | Redacted report, optional label, workspace id | Your configured backend | Only when sync is enabled and a workspace exists. |
| Share link | Report copy (re-redacted URL) and Agency white-label name | Your backend `sg_shares` table | Only when you click share. Anyone with the token can read it until it expires or is rotated. |
| Annotations | Author name, comment text, optional check id | Your backend `sg_annotations` | Only when you add a comment. Annotations are not part of public share responses. |
| AI review | Non-PII report payload (redacted URL, scores, category summaries, app/tracker names, truncated check summaries and evidence) | Endpoint configured by the operator (`AI_ENDPOINT`) | Only after checking the per-report AI consent box (`aiConsent: true`). |
| Anonymous product events | Event name and optional coarse labels (`mode`, `grade`, `provider`) | Backend `/api/analytics/events` → OpenTelemetry counter | Only when analytics is accepted in the consent banner and a backend is configured. No URLs, workspace ids, IP-based profiles or identifiers are stored. |
| Billing | Workspace id, plan, email entered in Stripe Checkout/Billing Portal | Stripe (only if `BILLING_PROVIDER=stripe`) | Only when an admin starts checkout or opens the billing portal. Mock billing sends nothing to Stripe. |
| Telemetry | Spans, metrics with route/outcome labels | OTLP endpoint configured by the operator | Only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. |

Rejecting analytics in the consent banner disables `/api/analytics/events` calls entirely; the banner lets you change your choice at any time.

## Sharing and expiry

- Share tokens are 24-byte random values prefixed with `shr_` and cannot be enumerated.
- Public share endpoints return the report, white-label name and timestamps only. Estranged or expired tokens return 404.
- Expiry: Free 30 days, Pro 90 days, Agency 365 days. Rotating a share link deletes all previous shares for that report.
- Share links are bearer links: anyone with the URL can read the report. Do not share reports containing evidence you consider sensitive.

## Backend data

A self-hosted backend stores only workspace and team data in Postgres (`sg_*` tables):

- `sg_workspaces`: id, name, plan, billing customer/subscription ids, white-label name, created timestamp.
- `sg_audits`: workspace id, audit id, report JSONB, label, share token reference and timestamps.
- `sg_shares`: share token, report snapshot, white-label name, expiry timestamps.
- `sg_usage`: workspace id, UTC month, audit and AI review counters.
- `sg_annotations`: workspace id, audit id, optional check id, author, body, resolved flag, timestamp.

Without `DATABASE_URL` the backend keeps this data in memory and loses it on restart. There is no central account database, no login and no shopper tracking. Workspace ids act as bearer capabilities for the team API; the backend does not receive IP addresses in reports and only logs operational metadata (logs redact `authorization`, `cookie` and `x-workspace-id` headers).

## Retention and deletion

- Delete local reports and clear history at any time in the web app or extension.
- Delete workspace reports with `audits.remove`, which removes the audit and its annotations and shares.
- Rotate share links to invalidate earlier tokens; expired shares are rejected on read.
- Clear site data or uninstall the extension to remove all local browser data.
- Self-hosted operators control Postgres backups, retention and deletion for their deployment.

## Third parties

You or your operator choose which optional services are used: a backend you host, Postgres, Stripe, Ollama or an OpenAI-compatible endpoint, and an OpenTelemetry collector. Those services are governed by their own terms and privacy practices. ShopGrade does not include advertising networks, cross-site tracking pixels or third-party analytics SDKs.
