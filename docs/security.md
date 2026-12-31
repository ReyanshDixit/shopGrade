# Security

Checklist against the current code. Items marked unverified need a live
environment to confirm.

- Secrets via environment variables only (`src/lib/env.ts`); no hard-coded
  provider/OAuth keys. `.env.example` documents required variables.
- Auth: Google OAuth via NextAuth/Auth.js, server-side ID-token
  verification (`src/lib/auth/google-token.ts`), HTTP-only session cookies
  with SameSite=Lax (`src/lib/auth/session.ts`).
- RBAC: `customer | admin` roles (`src/lib/auth/rbac.ts`); `/api/admin/*`
  routes verify role server-side and return 403 for non-admins. Order
  reads are scoped by session `user_id`
  (`getOrderForUser`/`listOrdersForUser`), including the SSE tracking
  stream.
- Input validation: Zod schemas in `src/lib/validation/`.
- Rate limiting: `src/lib/rate-limit.ts`, applied per-route via `withApi`
  (e.g. `/api/orders` 60/min). Agent/order-placement limits: verify per
  route before production.
- CSRF: NextAuth CSRF for auth routes; state-changing API routes rely on
  SameSite cookies — unverified end-to-end.
- Security headers: configured in `next.config.ts` (verify CSP,
  X-Content-Type-Options, Referrer-Policy before production).
- Audit logging: order events persisted per order; agent tool-call logging
  without PII is partially implemented — unverified.
- Dependency hygiene: pinned versions via pnpm lockfile; run `pnpm audit`
  in CI (unverified in this environment).
- Agent guardrails: answers grounded in retrieved records; no invented
  prices/stock/ETA; internal prompts/credentials never exposed.
