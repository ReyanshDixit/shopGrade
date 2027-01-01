# ShopGrade security

This document describes the controls implemented in the codebase and the deployment responsibilities that remain with the operator.

## Authentication

- Passwords are hashed with Argon2id (`@node-rs/argon2`); password policy requires at least 10 characters with lower, upper and numeric characters. Login failures return a generic message and run a dummy hash verification to reduce user enumeration through timing.
- Access tokens are short-lived JWTs (15 minutes by default) signed with `AUTH_SECRET` (minimum 32 characters) in httpOnly, `SameSite=Lax`, `Secure` (production) cookies.
- Refresh tokens are opaque 48-byte random values stored only as SHA-256 hashes, scoped to `/api/auth`, rotated on every refresh. Presentation of a revoked token revokes the entire token family and clears cookies.
- Google sign-in uses Auth.js v5 (`next-auth@5.0.0-beta.32`) with the Google provider, PKCE and Auth.js's own state/nonce/CSRF handling; sessions are signed JWT cookies (`authjs.session-token`, httpOnly, `SameSite=Lax`, `Secure` in production, 30-day expiry). The `signIn` callback independently verifies the Google ID token server-side (`src/lib/auth/google-token.ts`): RS256 signature against Google's JWKS, issuer `https://accounts.google.com`, audience `GOOGLE_CLIENT_ID`, expiry, `sub`/`email` presence and `email_verified === true`. Missing or invalid tokens reject sign-in. Accounts link only on verified email; a new OAuth user gets the `CUSTOMER` role; inactive users are rejected.
- AUTH_SECRET: required in production (>= 32 chars, `getAuthSecret()` throws when missing); the same secret signs Auth.js JWT sessions and legacy `sg_access` tokens.
- `getSessionUser()` accepts either session and always re-reads the `User` row from PostgreSQL, so role changes and deactivation take effect immediately. Legacy sessions are also checked on every request.
- Logout calls Auth.js `signOut()` from the UI, revokes the refresh-token family when present, clears cookies and writes an audit-friendly log line.
- Password reset and email verification tokens are 32-byte random values stored only as SHA-256 hashes with single-use consumption and expiry (30 minutes for reset, 24 hours for verification). Forgot-password always returns the same generic message to limit enumeration; reset and password change revoke refresh-token families.
- Customers can delete their own account after re-entering their password (or typing `DELETE` for OAuth-only accounts). Seller and admin accounts cannot be self-deleted from the storefront.
- Session cookies are httpOnly and cannot be read by JavaScript.
- Admin RBAC is enforced on the server twice: every `/api/admin/*` route calls `requireRole([...])` (`401` for anonymous, `403` for wrong role) and every `/admin/*` page calls `requirePageRole()` — anonymous users are redirected to `/login?next=...` and authenticated non-admins receive a real HTTP `403` from the Next.js `forbidden()` boundary (`src/app/forbidden.tsx`, `experimental.authInterrupts`). Admin API routes also check ownership for sellers and reject role/stock/total mass assignment.
- Grade's `place_demo_order` and `get_order_status` tools require the session user inside the tool itself; `get_order_status` queries `Order` with `userId = session.user.id`, so another account's order number returns "not found"; `place_demo_order` rejects guests and is limited to 5 orders per 5 minutes per account regardless of request wording.
- Grade conversations use an HMAC-SHA256 signed token (`sgc1.<payload>.<sig>`) bound to a keyed fingerprint of the caller's principal — the signed-in user id and/or an HttpOnly `sg_vid` visitor UUID cookie (`SameSite=Lax`, `Secure` in production). `/api/agent` and `/api/assistant` verify the signature, format, 12-hour expiry and owner before any retrieval or tool call; tampered, expired or foreign tokens return `403 FORBIDDEN`. Server-side history is stored in Redis under `agent:conv:v2:<key>` with the owner fingerprint re-checked on read and write, and capped at 12 sanitized user/assistant messages. Redis cache entries for public catalog search (`search:v1:`, `search:grade:v2:`) contain no user data and are purged on catalog import; user-specific cart/order data is never cached.

## Authorization

- `requireUser()` and `requireRole()` in `src/lib/auth/session.ts` guard every protected route handler and page. Anonymous API calls return `401`; wrong roles return `403`; page requests redirect to `/login?next=...`.
- Roles: `CUSTOMER`, `SELLER`, `ADMIN`. Only `ADMIN` can list orders, change order status, view metrics or list categories. `SELLER` and `ADMIN` can manage products, but sellers are scoped to products they created (list filter, ownership check on read/update/upload, `404` for products outside scope).
- Mass assignment is avoided: Zod schemas whitelist fields for product create/update, cart operations, checkout and status changes. Role, ownership, stock reservations and totals are never accepted from client input.

## Request hardening

- Same-origin enforcement on `POST`/`PUT`/`PATCH`/`DELETE`: if an `Origin` header is present it must match the request host or `APP_URL` host; requests with `Sec-Fetch-Site: cross-site` and no `Origin` are rejected.
- JSON endpoints require `Content-Type: application/json` and reject bodies over 1 MB with `413`.
- Security headers are set globally in `next.config.ts`: Content-Security-Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/microphone/geolocation/payment/usb disabled), HSTS in production, and `X-Powered-By` is disabled.
- CSP allows `'unsafe-inline'` styles for Next.js and does not enable `unsafe-eval`; review the policy when adding third-party scripts.
- Error responses never include stack traces. Unexpected errors are logged and sent to Sentry when configured, and the client receives only a generic message and request ID.

## Payments and webhooks

- Stripe webhooks are verified against the raw request body with the official SDK and `STRIPE_WEBHOOK_SECRET`; invalid or missing signatures return `400`.
- Razorpay webhooks are verified with an HMAC-SHA256 signature over the raw body using `RAZORPAY_WEBHOOK_SECRET` and constant-time comparison; invalid or missing signatures return `400`. `X-Razorpay-Event-Id` values are deduplicated through `WebhookEvent`.
- Cash on Delivery is server-side gated by `PAYMENTS_COD_ENABLED` and policy amount limits; it never creates a card/UPI payment record. UPI checkout returns `503` unless Razorpay keys are configured.
- Guest order confirmation requires the one-time access token whose hash is stored on the order (`guestAccessTokenHash`); confirmation lookups return `404` for missing or mismatched tokens and never list orders.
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
- Defaults: login 10/min/IP, register 10/min/IP, refresh 60/min/IP, checkout 10/min per user or guest identity, product search 120/min/IP, typeahead 90/min/IP, admin writes 60/min/IP, image presign 30/min/IP, `/api/agent` 20/min/IP (plus 5 demo orders per 5 minutes per account inside `place_demo_order`), legacy `/api/assistant` shares the same 20/min/IP Grade bucket, password forgot/change 5 per 15 min, password reset 10 per 15 min, email verification 20 per 15 min/IP and 3 resends per 15 min per user.
- Set `RATE_LIMIT_FAIL_CLOSED=true` in production if you prefer rejecting requests during a Redis outage instead of falling back to per-instance memory limits.
- IP addresses come from `x-forwarded-for` (first value) or `x-real-ip`. Only trust these headers behind a proxy you control; otherwise clients can spoof them. Put a WAF/load balancer in front and strip inbound forwarding headers.
- Because limits are keyed per IP (and per user for checkout), run a shared Redis so multiple web instances enforce one limit.

## Media upload security

- Uploads are presigned S3 PUTs with server-generated keys (`products/<productId>/<uuid>.<ext>`), content type restricted to JPEG/PNG/WebP/AVIF and size capped at 8 MB. `finalize` validates the key prefix and that the object belongs to the product. When the optional Supabase storage adapter is enabled, admin uploads use short-lived signed upload URLs generated with the server-only service-role key; the key never reaches the browser. Supabase downloads cap object size before buffering.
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
- Password reset, email verification, password change, saved addresses and customer self-service deletion are implemented. MFA is not implemented, and email verification is recorded without being enforced as a checkout gate.
- Password-reset and verification links are delivered only when `RESEND_API_KEY` is configured; without it, no email leaves the system.
- Grade (the ShopGrade Concierge) runs its embeddings and optional tool-planning model on the operator-configured provider (local Ollama by default; OpenRouter or NVIDIA NIM only when the operator sets `AGENT_PROVIDER` and a server-side key). Order data is never sent to an AI model: order intents and the account-scoped tools (`place_demo_order`, `get_order_status`, `list_user_orders`) run deterministically and those tool definitions are removed from every model request; `get_order_status` results are formatted deterministically from PostgreSQL and the legacy external reply rewriter is skipped for order intents. Provider keys are read only from the server environment and never logged or returned. Product/policy prompts contain only catalog or policy text. The browser retains visible messages only in component memory, clearing them at authentication changes; the server keeps at most the last 12 user/assistant turns in Redis for 30 minutes, keyed by the opaque conversation key and owner fingerprint, and falls back to bounded sanitized client history only when Redis is unavailable. Demo orders collect no payment and write no `Payment` row.
- The optional Supabase integration is storage-only and server-mediated through the service-role key; `SUPABASE_ANON_KEY` is reserved for future client features and is not required. If you add Row Level Security policies in Supabase, keep the media bucket read-only for anon and write-only for the service role.
- Razorpay, Stripe, Supabase, Google OAuth and AI keys belong in the secret manager; rotate them independently. Leaving AI and Supabase variables blank keeps the deterministic Grade tool loop and S3-compatible storage active.
- Browser extension (platform): the Chrome/Firefox manifests request only `storage`, `activeTab` and `scripting`, with no broad `host_permissions` and no always-on `content_scripts`. The audit collector is injected via `chrome.scripting.executeScript` into the active tab only when the user starts an audit, so the extension does not read pages in the background.

## Supply chain and build

- pnpm 12.3.4 with a committed lockfile and `--frozen-lockfile` installs. `pnpm-workspace.yaml` sets `minimumReleaseAge: 60`, so newly published packages must be at least 60 minutes old before a fresh install accepts them.
- The Dockerfile builds web and worker targets from pinned `node:22-alpine`; both run as non-root users (`nextjs` and `node`).
- GitHub Actions runs typecheck, lint, unit tests and build, then an integration job with Postgres, Redis, Meilisearch, LocalStack S3, migrations, seed and smoke tests.

## Reporting a vulnerability

Do not open a public issue for security reports. Contact the repository owner directly with reproduction steps and affected versions.
