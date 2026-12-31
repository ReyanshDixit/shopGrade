# API reference

The backend is a Fastify server (default `http://localhost:4318`). It exposes a small REST surface plus tRPC procedures under `/trpc`. There is no login or account system: workspace access is based on knowing the workspace id, or optionally on a workspace-scoped API key sent in the `x-api-key` header. Treat workspace ids, API keys and share tokens as secrets.

## Conventions

- JSON request and response bodies use `Content-Type: application/json`.
- HTTP errors use `{ "error": { "code": "STRING_CODE", "message": "Human readable" } }`.
- tRPC errors use standard tRPC error codes: `BAD_REQUEST`, `CONFLICT`, `NOT_FOUND`, `FORBIDDEN`, `TOO_MANY_REQUESTS`, `PRECONDITION_FAILED`, `BAD_GATEWAY`, `INTERNAL_SERVER_ERROR`.
- CORS is restricted to `WEB_ORIGIN` (comma-separated, or `*`) plus `chrome-extension://`, `moz-extension://` and `safari-web-extension://` origins. Allowed request headers are `content-type` and `x-api-key`.
- Request bodies are limited by `BODY_LIMIT_BYTES` (default 1 MB).
- IDs: workspace ids match `^[A-Za-z0-9_-]{8,64}$`, audit ids `^[A-Za-z0-9_-]{3,80}$`, share tokens `^shr_[A-Za-z0-9_-]{16,80}$`, API keys `^sgk_[A-Za-z0-9_-]{16,120}$`.
- Rate limiting: `/trpc`, `/api/fetch-store` and `/api/billing/webhook` use an in-memory sliding window (per client IP; `/trpc` is also limited per workspace id). Rejections return `429` with a `Retry-After` header and `{ "error": { "code": "RATE_LIMITED", "message": "...", "retryAfterSeconds": N } }`. Defaults: 300 tRPC, 30 fetch-store and 120 webhook requests per 60 s; override with `RATE_LIMIT_ENABLED`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_TRPC_MAX`, `RATE_LIMIT_FETCH_STORE_MAX`, `RATE_LIMIT_WEBHOOK_MAX` (bounded values).
- API keys: send `x-api-key: sgk_...` on `/trpc` requests. A valid key authorizes only its own workspace (`workspaceId` inputs must match, otherwise `FORBIDDEN`) and only procedures allowed by its scopes (`read`, `write`, `billing`, `admin`). Malformed or revoked keys return `401 INVALID_API_KEY`. Requests without `x-api-key` keep the legacy workspace-id capability behaviour; public procedures (`health.ping`, `billing.plans`, `share.get`) work either way.

## REST endpoints

### `GET /health`

Liveness and configuration summary. No auth.

```json
{
  "ok": true,
  "service": "shopgrade-backend",
  "version": "1.0.0",
  "time": "2026-12-30T10:00:00.000Z",
  "repository": "postgres",
  "billing": "stripe",
  "aiConfigured": true
}
```

`repository` is `"postgres"` or `"memory"`; `billing` is `"stripe"` or `"mock"`; `aiConfigured` is true when `AI_ENDPOINT` is set.

### `POST /api/fetch-store`

Fetches a public storefront page for the web app and returns sanitised HTML. The response is not persisted.

Request:

```json
{ "url": "https://store.example/products/widget" }
```

Success response:

```json
{
  "url": "https://store.example/products/widget",
  "requestedUrl": "https://store.example/products/widget",
  "status": 200,
  "html": "<!doctype html>...",
  "headers": { "content-type": "text/html; charset=utf-8" },
  "bytes": 48213,
  "elapsedMs": 412,
  "redirects": 0
}
```

Guard rails and error codes:

| Status | Code | When |
| --- | --- | --- |
| 400 | `INVALID_URL` | Missing, malformed, non-http(s) or credentialed URL. |
| 403 | `BLOCKED_PORT` | Port is not 80 or 443. |
| 403 | `BLOCKED_ADDRESS` | Local hostname, private/loopback/reserved IP literal or DNS result, or blocked hostname. |
| 403 | `BLOCKED_REDIRECT` | Redirect targets a non-web protocol or blocked address. |
| 413 | `HTML_TOO_LARGE` | Body exceeds `PROXY_MAX_BYTES` (default 3 MB). |
| 422 | `NOT_HTML` | Upstream content type is not HTML. |
| 502 | `DNS_ERROR`, `UPSTREAM_STATUS`, `UPSTREAM_UNREACHABLE`, `UPSTREAM_STREAM_ERROR`, `UNSUPPORTED_ENCODING`, `DECOMPRESSION_FAILED`, `TOO_MANY_REDIRECTS`, `BAD_REDIRECT` | Upstream fetch failures. |
| 504 | `UPSTREAM_TIMEOUT` | Exceeded `PROXY_TIMEOUT_MS` (default 12 s) or the 5-redirect limit with no remaining time. |

### `GET /api/reports/:token`

Public read-only access to an unexpired share link. Returns the redacted report and optional Agency white-label name. Annotations, workspace ids and usage are never returned. Invalid or expired tokens return `404 NOT_FOUND`.

```json
{
  "report": { "schemaVersion": 1, "id": "aud_...", "score": { "overall": 82, "grade": "B" } },
  "whiteLabelName": "Acme Studio",
  "sharedAt": "2026-12-30T10:00:00.000Z",
  "expiresAt": "2027-03-30T10:00:00.000Z"
}
```

### `POST /api/billing/webhook`

Stripe webhook receiver. Only active when `BILLING_PROVIDER=stripe`; otherwise returns `400 WEBHOOK_UNSUPPORTED`. Requires the raw body and a valid `stripe-signature` header verified with `STRIPE_WEBHOOK_SECRET` (timestamp tolerance 5 minutes).

Handled events:

- `checkout.session.completed`: upgrades the workspace referenced by `client_reference_id` or `metadata.workspace_id` to `metadata.plan` (`pro` or `agency`) and stores the customer and subscription ids.
- `customer.subscription.updated` / `customer.subscription.deleted`: syncs active state and plan from subscription metadata; inactive or deleted subscriptions return the workspace to `free`.
- Other events are ignored.

Events are recorded by Stripe event id (`id: "evt_..."`) in a billing event ledger. A duplicate delivery of the same event id returns `200` with `{ "received": true, "type": "...", "applied": false, "duplicate": true, "workspaceId": "ws_...", "plan": "pro" }` and does not mutate the workspace again.

Response: `{ "received": true, "type": "checkout.session.completed", "applied": true, "duplicate": false, "workspaceId": "ws_...", "plan": "pro" }`.

### `POST /api/analytics/events`

Accepts anonymous, aggregated product events. Only active after user consent; the endpoint itself does not check consent (the caller does) but only allow-listed labels are counted and nothing is stored.

Allowed `event` values: `audit_completed`, `share_created`, `ai_review_completed`, `sync_enabled`. Optional coarse labels: `mode` (`live`, `snapshot`, `extension`, `cli`, `web`), `grade` (`A`–`F`), `provider` (`ollama`, `openai`). Any other fields (URLs, workspace ids, emails) are ignored.

Response `202 { "ok": true }`. Unknown event names return `400 INVALID_EVENT`.

### `POST /api/billing/mock-upgrade`

Development helper, available only when `BILLING_PROVIDER=mock` (otherwise `403 FORBIDDEN`).

Request: `{ "workspaceId": "ws_...", "plan": "pro" | "agency" | "free" }`. Response: `{ "workspace": { ... } }`. Missing workspace returns `404 NOT_FOUND`.

## tRPC procedures

Batch is not enabled. Queries use `GET /trpc/<router>.<procedure>?input=<urlencoded JSON>`; mutations use `POST /trpc/<router>.<procedure>` with a JSON body. SuperJSON is not enabled, so plain JSON in and out.

### health

| Procedure | Type | Input | Output |
| --- | --- | --- | --- |
| `health.ping` | query | none | `{ ok: true, service, time, billingProvider, aiConfigured, repository }` |

### workspace

| Procedure | Type | Input | Output |
| --- | --- | --- | --- |
| `workspace.ensure` | mutation | `{ workspaceId?: string, name?: string }` optional | `Workspace` |
| `workspace.rename` | mutation | `{ workspaceId, name?: string, whiteLabelName?: string \| null }` | `Workspace` |
| `workspace.usage` | query | `{ workspaceId }` | `UsageSummary` |
| `workspace.members.list` | query | `{ workspaceId }` | `{ members: WorkspaceMember[], seats, used }` |
| `workspace.members.add` | mutation | `{ workspaceId, email, name?, role?: "owner" \| "admin" \| "member" }` | `WorkspaceMember` |
| `workspace.members.remove` | mutation | `{ workspaceId, id }` | `{ ok: boolean }` |
| `workspace.apiKeys.list` | query | `{ workspaceId }` | `{ apiKeys: WorkspaceApiKeySummary[] }` |
| `workspace.apiKeys.create` | mutation | `{ workspaceId, name, scopes?: ApiKeyScope[] }` | `{ apiKey: WorkspaceApiKeySummary, key: string }` |
| `workspace.apiKeys.revoke` | mutation | `{ workspaceId, id }` | `{ apiKey: WorkspaceApiKeySummary }` |

`workspace.ensure` returns the existing workspace when the id is known; otherwise it creates a `free` workspace with a generated `ws_` id. `workspace.rename` rejects a non-empty `whiteLabelName` unless the plan is `agency` (`FORBIDDEN`).

`Workspace`: `{ id, name, plan, createdAt, billingCustomerId, stripeSubscriptionId, whiteLabelName }`.

`UsageSummary`: `{ workspace, period: "YYYY-MM", plan, auditsUsed, auditsLimit, auditsRemaining, aiReviewsUsed, aiReviewsLimit, aiReviewsRemaining }`.

`WorkspaceMember`: `{ id, workspaceId, email, name, role, createdAt }` (`email` is normalised to lowercase; duplicates return `CONFLICT`). Adding a member enforces the plan seat limit (`limitsFor(plan).seats`: 1 free, 3 pro, 15 agency; `FORBIDDEN` when full). Removing the last member or the last `owner` returns `BAD_REQUEST`.

`WorkspaceApiKeySummary`: `{ id, workspaceId, name, prefix, scopes, createdBy, createdAt, lastUsedAt, revokedAt }`; the key hash is never returned. `workspace.apiKeys.create` returns the raw `sgk_...` key exactly once (only its SHA-256 hash is stored); `scopes` defaults to `["read", "write"]` and accepts `read`, `write`, `billing`, `admin`. `read` covers workspace/audit/annotation/member listing, `write` covers audit/annotation/AI mutations, `billing` covers checkout/portal, and `admin` is required for rename plus member add/remove and API key list/create/revoke. Revoking sets `revokedAt`; revoked keys stop authorizing immediately. Duplicate revoke is idempotent; up to 25 active keys per workspace are allowed.

### audits

| Procedure | Type | Input | Output |
| --- | --- | --- | --- |
| `audits.record` | mutation | `{ workspaceId, report: AuditReport, label?: string }` | `{ audit, usage, counted }` |
| `audits.list` | query | `{ workspaceId, limit?: 1..100 (default 50) }` | `{ audits: AuditListItem[], total }` |
| `audits.get` | query | `{ workspaceId, id }` | `StoredAudit \| null` |
| `audits.remove` | mutation | `{ workspaceId, id }` | `{ ok: boolean }` |
| `audits.share` | mutation | `{ workspaceId, id, rotate?: boolean }` | `{ token, path, createdAt, expiresAt, rotated }` |

`audits.record` re-redacts `report.url` server-side before storage. Recording a new report id increments the monthly audit counter for the workspace's plan and returns `TOO_MANY_REQUESTS` when the limit is reached. Re-recording an existing id updates the stored report without consuming quota (`counted: false`).

`audits.share` returns the existing unexpired token unless `rotate: true`, in which case it creates a new token and deletes the old shares for that audit. Expiry is 30/90/365 days for free/pro/agency. Agency workspaces attach `whiteLabelName` to shares.

`AuditListItem`: `{ id, workspaceId, url, host, label, mode, overall, grade, confidence, auditedAt, createdAt, updatedAt, shared }`.

### share

| Procedure | Type | Input | Output |
| --- | --- | --- | --- |
| `share.get` | query | `{ token }` | `{ report, whiteLabelName, sharedAt, expiresAt }` |

Expired or unknown tokens return `NOT_FOUND`.

### ai

| Procedure | Type | Input | Output |
| --- | --- | --- | --- |
| `ai.review` | mutation | `{ workspaceId, report, auditId?, aiConsent: true, model? }` | `{ review, attached, usage }` |

Requires `aiConsent: true` (`BAD_REQUEST` otherwise) and a configured `AI_ENDPOINT` (`PRECONDITION_FAILED` otherwise). When `auditId` is supplied, the stored report is used and the returned review is attached to it (`attached: true`). Each successful review increments the monthly AI counter (limits: 5 free, 100 pro, 500 agency) and returns `TOO_MANY_REQUESTS` at the cap. Provider failures map to `BAD_GATEWAY`. The payload contains only redacted, non-PII report content.

### annotations

| Procedure | Type | Input | Output |
| --- | --- | --- | --- |
| `annotations.list` | query | `{ workspaceId, auditId }` | `{ annotations: Annotation[] }` |
| `annotations.create` | mutation | `{ workspaceId, auditId, checkId?, author, body }` | `Annotation` |
| `annotations.update` | mutation | `{ workspaceId, auditId, id, body?, resolved? }` | `Annotation` |
| `annotations.remove` | mutation | `{ workspaceId, auditId, id }` | `{ ok: boolean }` |

Annotations require the audit to exist in the workspace. Maximum 100 per report; `author` 1–60 chars, `body` 1–1000 chars. `Annotation`: `{ id, workspaceId, auditId, checkId, author, body, resolved, createdAt }`.

### billing

| Procedure | Type | Input | Output |
| --- | --- | --- | --- |
| `billing.plans` | query | none | `{ provider, plans }` |
| `billing.checkout` | mutation | `{ workspaceId, plan: "pro" \| "agency" }` | `{ url, provider, plan, mode }` |
| `billing.portal` | mutation | `{ workspaceId }` | `{ url }` |

`billing.plans` returns each plan with `aiReviewLimitPerMonth` and `shareExpiryDays`. With mock billing, `checkout` returns a local URL and `portal` returns a URL back to the app (no Stripe customer exists). With Stripe, both call the Stripe API and surface failures as tRPC errors (`BAD_GATEWAY` for Stripe errors, `PRECONDITION_FAILED` when a price id is missing).

## Types

### AuditReport (schema version 1)

Top-level fields: `schemaVersion`, `engineVersion`, `id`, `url`, `host`, `mode`, `auditedAt`, `durationMs`, `score`, `summary`, `checks`, `metrics`, `criticalFindings`, `shopify`, optional `aiReview`, optional `domMutationBatches`.

`score`: `{ overall, grade, confidence, categories: CategoryScore[] }` where each category has `category`, `label`, `score`, `weight`, `status`, `checks` counts.

`checks[]`: `{ id, category, title, status, score, weight, impact, summary, recommendation, evidence }`.

`shopify`: `{ detected, confidence, strongSignals, weakSignals, theme, apps, trackers, consentSignals, shopifyCdnAssets, shopifySections, customerPrivacyApi, trackingPixelCount }`.

Full TypeScript definitions are exported from `@shopgrade/core` (`packages/core/src/types.ts`).

## Client usage

The web app wraps the backend in `packages/web/src/lib/backend.ts` (`backendFetch`, `requestAuditReview`, `recordCloudAudit`, `listCloudAudits`, `createShareLink`, `fetchSharedReport`, analytics helpers). The CLI can use the proxy with `--proxy <backend-url>` or `SHOPGRADE_PROXY_URL`, which calls only `/api/fetch-store`.
