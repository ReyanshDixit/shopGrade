# ShopGrade security

This document describes the controls implemented in the codebase and the deployment responsibilities that remain with the operator.

## Authentication

- Passwords are hashed with Argon2id (`@node-rs/argon2`); password policy requires at least 10 characters with lower, upper and numeric characters. Login failures return a generic message and run a dummy hash verification to reduce user enumeration through timing.
- Access tokens are short-lived JWTs (15 minutes by default) signed with `AUTH_SECRET` (minimum 32 characters) in httpOnly, `SameSite=Lax`, `Secure` (production) cookies.
- Refresh tokens are opaque 48-byte random values stored only as SHA-256 hashes, scoped to `/api/auth`, rotated on every refresh. Presentation of a revoked token revokes the entire token family and clears cookies.
- Google OIDC uses PKCE with S256, a signed short-lived state cookie and strict redirect URI validation. Accounts link only on verified email; a new OAuth user gets the `CUSTOMER` role.
- Logout revokes the refresh-token family, clears cookies and writes an audit-friendly log line.
- Session cookies cannot be read by JavaScript. Admin pages are client-rendered and call `/api/admin/*` only after the server-side layout check passes.

## Authorization

- `requireUser()` and `requireRole()` in `src/lib/auth/session.ts` guard every protected route handler and page. Anonymous API calls return `401`; wrong roles return `403`; page requests redirect to `/login?next=...`.
- Roles: `CUSTOMER`, `SELLER`, `ADMIN`. Only `ADMIN` can list orders, change order status, view metrics or list categories. `SELLER` and `ADMIN` can manage products, but sellers are scoped to products they created (list filter, ownership check on read/update/upload, `404` for products outside scope).
- Mass assignment is avoided: Zod schemas whitelist fields for product create/update, cart operations, checkout and status changes. Role, ownership, stock reservations and totals are never accepted from client input.

## Request hardening

- Same-origin enforcement on `POST`/`PUT`/`PATCH`/`DELETE`: if an `Origin` header is present it must match the request host or `APP_URL` host; requests with `Sec-Fetch-Site: cross-site` and no `Origin` are rejected.
- JSON endpoints require `Content-Type: application/json` and reject bodies over 1 MB with `413`.
- Security headers are set globally in `next.config.ts`: Content-Security-Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/microphone/geolocation disabled), HSTS in production, and `X-Powered-By` is disabled.
- CSP allows `'unsafe-inline'` styles for Next.js and does not enable `unsafe-eval`; review the policy when adding third-party scripts.
- Error responses never include stack traces. Unexpected errors are logged and sent to Sentry when configured, and the client receives only a generic message and request ID.

## Payments and webhooks

- Stripe webhooks are verified against the raw request body with the official SDK and `STRIPE_WEBHOOK_SECRET`; invalid or missing signatures return `400`.
- Webhook idempotency uses a unique `WebhookEvent.eventId` constraint: the first delivery processes, later deliveries return `{ duplicate: true }` without side effects.
- Checkout requires an `Idempotency-Key` header. Records are scoped per user, compared through a canonical hash of the request (key order independent); mismatched reuse returns `409`.
- Paid events change order/payment/reservation state inside a database transaction with conditional updates, so concurrent duplicate or out-of-order deliveries cannot double-consume or double-release stock.
- A payment that arrives after an order was cancelled is refunded automatically through Stripe.
- `STRIPE_API_BASE` exists only to point local end-to-end tests at `stripe-mock`; leave it unset in production.
- Never log or persist card data. Checkout is Stripe-hosted, keeping the deployment out of PCI scope for cardholder data (confirm your own SAQ scope with your provider).

## Inventory and order integrity

- Inventory holds use conditional SQL updates (`stock - reserved >= quantity`) that are safe under concurrent checkouts; the end-to-end test verifies that two simultaneous buyers racing for the last unit produce exactly one `201` and one `409` with stock `1`, reserved `1`.
- Reservations expire through a worker sweeper and through `checkout.session.expired` webhooks; both paths release reserved units at most once.
- Order state transitions are validated server-side; backwards or invalid transitions return `409`.
- Refunds restock once per paid order based on `charge.refunded` metadata/order linkage, and duplicate refund events return `already_refunded`.

## Rate limiting and abuse controls

- Sliding-window rate limits are enforced in `src/lib/rate-limit.ts` with an atomic Redis Lua script and an in-process fallback when Redis is unavailable.
- Defaults: login 10/min/IP, register 10/min/IP, refresh 60/min/IP, checkout 10/min/user, product search 120/min/IP, typeahead 90/min/IP, admin writes 60/min/IP, image presign 30/min/IP.
- Set `RATE_LIMIT_FAIL_CLOSED=true` in production if you prefer rejecting requests during a Redis outage instead of falling back to per-instance memory limits.
- IP addresses come from `x-forwarded-for` (first value) or `x-real-ip`. Only trust these headers behind a proxy you control; otherwise clients can spoof them. Put a WAF/load balancer in front and strip inbound forwarding headers.
- Because limits are keyed per IP (and per user for checkout), run a shared Redis so multiple web instances enforce one limit.

## Media upload security

- Uploads are presigned S3 PUTs with server-generated keys (`products/<productId>/<uuid>.<ext>`), content type restricted to JPEG/PNG/WebP/AVIF and size capped at 8 MB. `finalize` validates the key prefix and that the object belongs to the product.
- The worker decodes and re-encodes images with sharp, which strips metadata and neutralizes polyglot payloads; only generated AVIF/WebP derivatives are referenced by the storefront.
- The LocalStack init script sets a public-read policy for the whole bucket for local convenience, which also makes uploaded originals readable in development. For production, use a private bucket plus CloudFront signed URLs or a public-read policy limited to derivative prefixes (for example `products/*/derivatives/*`), and block public ACLs on the bucket otherwise.

## Secrets and configuration

- `.env` is gitignored; `.env.example` contains development-only values. `.env.example` quotes seed passwords because `#` begins a comment in dotenv files.
- The seed script refuses `NODE_ENV=production` and non-local database hosts by default. `SEED_ALLOW_REMOTE_DATABASE=true` is an explicit non-production override; never point the demo seed at production or customer data.
- Production requires `AUTH_SECRET` and `DATABASE_URL`; missing values fail closed at runtime.
- Use a secret manager for production secrets and avoid putting `$` values unquoted in `.env` when using Docker Compose interpolation.
- Rotate `AUTH_SECRET` only with a plan for invalidating sessions; rotate Stripe, S3 and OAuth secrets independently.
- `METRICS_TOKEN` protects `/api/metrics` with a constant-time bearer-token comparison. In production an unset token makes the route return `404`; in development it is publicly readable for convenience.

## Data protection and privacy

- Personal data is limited to account, address, order and cart records; audit and webhook tables hold IDs and metadata rather than card numbers.
- Cookies are httpOnly and scoped. A cookie consent banner and privacy/terms pages are included; review and adapt them with counsel for your jurisdiction (GDPR/DPDP/CCPA) before launch.
- No password reset, email verification enforcement, MFA or self-service account deletion is implemented yet; add these before handling real customer data at scale.

## Supply chain and build

- pnpm 12.3.4 with a committed lockfile and `--frozen-lockfile` installs. `pnpm-workspace.yaml` sets `minimumReleaseAge: 60`, so newly published packages must be at least 60 minutes old before a fresh install accepts them.
- The Dockerfile builds web and worker targets from pinned `node:22-alpine`; both run as non-root users (`nextjs` and `node`).
- GitHub Actions runs typecheck, lint, unit tests and build, then an integration job with Postgres, Redis, Meilisearch, LocalStack S3, migrations, seed and smoke tests.

## Reporting a vulnerability

Do not open a public issue for security reports. Contact the repository owner directly with reproduction steps and affected versions.
