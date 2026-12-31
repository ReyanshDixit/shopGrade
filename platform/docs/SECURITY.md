# Security model

This document describes the security properties ShopGrade aims to provide, the controls that enforce them, and the deployment responsibilities that stay with the operator.

## Reporting a vulnerability

Please report suspected vulnerabilities privately to the repository maintainers (for example through a GitHub security advisory) rather than opening a public issue. Include the affected endpoint or surface, reproduction steps and impact. Do not test against deployments you do not own.

## Assets and trust boundaries

| Asset | Boundary |
| --- | --- |
| Local reports, settings and AI keys | Browser storage (IndexedDB, localStorage, sessionStorage, extension `storage.local`). Accessible to anyone using the same browser profile and to scripts on the same origin. |
| Workspace id | Capability for the team API. Anyone who knows it can read and write that workspace's reports, annotations and usage. The web app generates random ids (`ws_` + random bytes) and stores them locally. |
| Workspace API key | Optional workspace-scoped credential (`sgk_` + 192 random bits) sent in `x-api-key`. Only its SHA-256 hash is stored; the raw key is shown once. Keys can be scoped (`read`, `write`, `billing`, `admin`) and revoked. |
| Share token | Capability for one report snapshot. Random 24-byte token, expiring, revocable by rotation. |
| Backend environment secrets | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `AI_API_KEY`, `DATABASE_URL`. Never sent to browsers except AI keys entered by the user in their own tab. |
| Public storefront content | Untrusted HTML fetched by the proxy or parsed locally. |

There are no user accounts, passwords or cookies in the platform. Authentication for workspaces and shares is bearer-token based: either the workspace id capability or an optional workspace-scoped API key.

## Controls

### URL proxy and SSRF protection

`fetchStoreHtml` (`packages/backend/src/proxy.ts`) treats the target as hostile:

- Only `http:` and `https:` URLs are accepted; embedded credentials, empty hosts and non-80/443 ports are rejected.
- Local hostnames (`localhost`, `*.local`, `*.internal`, `*.localhost`, `*.home.arpa`, metadata hostnames) are blocked.
- DNS resolution goes through a guarded `lookup` that rejects private, loopback, link-local, CGNAT (100.64.0.0/10), multicast, broadcast, documentation and reserved IPv4 ranges, plus IPv6 loopback, unspecified, unique-local (`fc00::/7`), link-local (`fe80::/10`), multicast and IPv4-mapped private addresses. The vetted address is pinned to the socket to prevent DNS rebinding.
- Redirects (maximum 5) are re-validated with the same rules; non-web protocols are blocked.
- Only HTML content types are returned; compressed bodies are capped and size limits apply before and after decompression (`PROXY_MAX_BYTES`, default 3 MB). Timeouts default to 12 s and the whole fetch is bounded.
- Response headers are sanitised before returning to the browser (no `set-cookie`, `authorization`, hop-by-hop headers).
- Fetched HTML is returned to the caller and not persisted or logged.
- `ALLOW_PRIVATE_PROXY=true` disables the private-address checks. It exists for the Playwright E2E suite and must never be set in public production. Compose and `.env.example` default it to `false`.

The CLI's direct fetch accepts only `http:`/`https:` URLs and caps responses at 5 MB, but intentionally runs on the user's machine and can reach private or staging hosts. Use `--proxy` to delegate fetching to a backend, where the full proxy guardrails above apply.

### Browser surfaces

- No `dangerouslySetInnerHTML` is used to render audited storefront content; reports render extracted text as React text nodes.
- The extension declares the minimum practical permissions (`storage`, `activeTab`, `scripting`), uses CSP `script-src 'self'; object-src 'self'` for extension pages, and bundles no remote code.
- The web app service worker never caches `/api/` or `/trpc/` responses and is skipped during automated browser runs (`navigator.webdriver`) and when `?nosw` is present.
- CORS on the backend only allows configured web origins and browser extension origins.
- AI API keys entered in the web app stay in sessionStorage for the current tab and are never stored in reports.

### Backend

- JSON bodies are limited by `BODY_LIMIT_BYTES` (default 1 MB). Zod schemas validate every tRPC input (id shapes, lengths, enums, score ranges).
- Reports are re-redacted server-side on `audits.record` and before share snapshots are stored.
- Public share routes validate token format, expiry and existence; they do not expose annotations or workspace metadata.
- Stripe webhooks verify the `stripe-signature` HMAC-SHA256 with constant-time comparison and a 5-minute timestamp tolerance; the raw body is preserved before JSON parsing. Mock upgrade and mock billing endpoints are disabled when a real billing provider is configured.
- Stripe webhook events are deduplicated by provider event id (`evt_...`) in a billing event ledger, so replayed deliveries are acknowledged without reapplying plan changes. Failed attempts release their claim so provider retries still work.
- `/trpc`, `/api/fetch-store` and `/api/billing/webhook` use an in-memory sliding-window rate limiter (per client IP, plus per workspace for `/trpc`) returning `429` with `Retry-After`. Defaults are 300, 30 and 120 requests per 60 s and can be tuned with `RATE_LIMIT_ENABLED`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_TRPC_MAX`, `RATE_LIMIT_FETCH_STORE_MAX` and `RATE_LIMIT_WEBHOOK_MAX`.
- Workspace members have roles (`owner`, `admin`, `member`), are capped by the plan seat limit and cannot remove the last member or last owner. Workspace API keys are workspace-scoped: `x-api-key` calls targeting another workspace or lacking the required scope (`read`, `write`, `billing`, `admin`) are rejected (`FORBIDDEN`); malformed/revoked keys return `401 INVALID_API_KEY`. Requests without a key keep the workspace-id capability behaviour.
- Postgres schema changes run through versioned SQL migrations (`packages/backend/migrations`) applied at boot under an advisory lock and recorded in `sg_schema_migrations`; edited applied migrations fail checksum verification.
- The error handler hides internal error messages for 5xx responses when `NODE_ENV=production`.
- Fastify logs redact `authorization`, `cookie` and `x-workspace-id` headers.
- Analytics events are allow-listed; arbitrary properties are dropped.

### Privacy controls

See [PRIVACY.md](PRIVACY.md). Summary: redacted URLs, no raw HTML in reports, no shopper PII, consent-gated AI review and anonymous analytics, local-first storage.

## Known limitations

- Workspace ids and share tokens are bearer capabilities. API keys are optional and must be issued explicitly; requests without a key still rely on the workspace id alone. The built-in rate limiter is in-memory per process (not shared across replicas) and uses Fastify `trustProxy`, so put the backend behind an authenticating reverse proxy or API gateway with its own edge rate limits if you expose it publicly.
- Postgres data is not encrypted at rest by the application; use encrypted volumes or a managed database.
- Stripe subscription state is driven by webhooks; missed webhooks can leave a workspace on a stale plan until the next event. The event ledger prevents duplicate application, but delivery still depends on Stripe retries reaching the endpoint.
- Report evidence can include optional storefront-controlled strings (theme names, app evidence). Treat shared reports as untrusted input when consuming them in other systems.
- Extension content scripts run on all http(s) pages so an audit can start from any storefront tab; they only collect data when the audit is requested.
- The proxy blocks private address space at fetch time, but operators should still run it in a network segment without access to internal metadata services.

## Hardening checklist for operators

- Set `NODE_ENV=production`, `WEB_ORIGIN=https://your-web-origin`, and keep `ALLOW_PRIVATE_PROXY=false`.
- Terminate TLS at a reverse proxy and add authentication, edge request rate limits and body size limits in front of the backend; tune the backend's built-in `RATE_LIMIT_*` buckets for your traffic.
- Use a least-privilege Postgres role and encrypted backups.
- Store secrets in a secret manager; never commit `.env`.
- Use Stripe test keys in staging and register the webhook endpoint with only the events listed in [API.md](API.md).
- Point `OTEL_EXPORTER_OTLP_ENDPOINT` at a collector you control, or leave it empty to disable export.
- Review the privacy policy and terms pages for your jurisdiction and business details before a public launch; the bundled pages are plain-language templates, not legal advice.
