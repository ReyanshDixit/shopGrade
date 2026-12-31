# Grade — ShopGrade Concierge

Grade is ShopGrade's shopping agent. It has its own name, icon
(Grade logo/avatar components in `src/components/store/grade-identity.tsx`) and system prompt (`GRADE_SYSTEM_PROMPT` in
`src/lib/ai/grade/agent.ts`), and answers using structured tool calls over the
live 2,000-product catalog (fashion plus 12 other aisles), deterministic
shipping rules, the shopper's real orders and the ShopGrade policy library.
It also holds ordinary conversation: greetings, thanks, identity/capability
questions, follow-ups that keep prior product context ("under ₹500", "size L",
"cheaper ones") and one clarifying question when the request is missing or
ambiguous.

Grade works without an LLM: the deterministic tool loop always calls the same
six tools; the optional chat provider plans only the public catalog/shipping tools, while account-scoped order tools stay deterministic. With Ollama running,
catalog search also uses pgvector semantic similarity alongside PostgreSQL
full-text ranking.

## Surfaces

- `/assistant` — full-page "Grade · ShopGrade Concierge" chat. Supports
  `?q=<message>` deep links.
- Floating widget — bottom-right **Ask Grade** button with the Grade avatar,
  hidden on `/assistant` and `/admin`.
- `/dashboard` — signed-in landing page after Google sign-in with links to
  Grade, account orders and (for sellers/admins) the admin workspace.
- Header/footer link to `/assistant`; the page and widget share a
  `sessionStorage` thread (`shopgrade_grade_thread_v1`, last 24 messages).

## API contract

`POST /api/agent` — no authentication required for product, shipping and
policy questions; order placement and order status require a session. Same-origin
protection (CSRF) applies to every POST.

Request (`agentRequestSchema`, shared with the legacy assistant schema):

```json
{
  "message": "warm jacket for a 10-year-old boy",
  "conversationId": "sgc1.<payload>.<hmac from the previous response>",
  "history": [{ "role": "user", "content": "..." }]
}
```

`message` is 1–1000 characters; `history` is at most 12 user/assistant turns.
The server resolves the session and cart from cookies — the client never sends
a user id, order id or cart contents. Rate limits: **20/min/IP** on `/api/agent`
and **5 demo orders per 5 minutes per account**, enforced inside the
`place_demo_order` tool regardless of how the request was phrased.

### Conversation session protocol

1. On a new conversation the server sets an HttpOnly `sg_vid` visitor cookie
   (random UUID, 30 days, `SameSite=Lax`, `Secure` in production) and returns
   a signed token `conversationId = "sgc1." + base64url(payload) + "." + HMAC`.
2. The payload carries the opaque conversation key, a keyed owner fingerprint
   (never the raw user id or visitor id), issue time and a 12-hour expiry. The
   HMAC uses `AUTH_SECRET` with constant-time comparison.
3. Every request verifies signature, format and expiry, then checks that the
   owner fingerprint matches one of the caller's principals: `user:<id>` when
   signed in, plus `guest:<sg_vid>` for the same browser (so a guest thread can
   continue after sign-in only on that browser). A missing, tampered, expired or
   foreign token returns `403 FORBIDDEN` before retrieval or any tool runs.
4. Recent turns are stored server-side in Redis at `agent:conv:v1:<key>` for 30
   minutes, re-checking the same owner fingerprint on every read/write. When
   Redis is not configured, Grade falls back to the bounded, sanitized client
   `history`.
5. `/api/agent` session isolation tests live in `tests/grade-agent.test.ts`.

Response (`Cache-Control: no-store`) extends the assistant response:

```json
{
  "reply": "Demo order SG-… is placed … Status: demo order placed (demo_placed). …",
  "intent": "order_placed",
  "grounded": true,
  "aiGenerated": false,
  "products": [],
  "policies": [],
  "orders": [],
  "actions": [],
  "suggestions": [],
  "filters": { "query": "…" },
  "conversationId": "…",
  "agent": { "name": "Grade", "title": "ShopGrade Concierge", "icon": "grade" },
  "toolCalls": [{ "name": "place_demo_order", "arguments": {}, "ok": true, "summary": "order SG-… placed (demo_placed)" }],
  "retrieval": { "backend": "hybrid", "embeddingUsed": true, "categoryPath": "fashion/boys/outerwear" }
}
```

Intents: `product_search`, `shipping_estimate`, `order_placed`, `order_status`,
`order_history`, `greeting`, `smalltalk`, `clarification`, `help`, `fallback`,
plus the policy/cart/checkout intents delegated to the deterministic policy
engine in `src/lib/ai/assistant-service.ts`.

Each item in `policies` is an `AssistantPolicy`. Alongside the legacy fields
(`slug`, `title`, `category`, `href`, `heading`, `excerpt`, `updatedAt`) it may
carry the versioned citation metadata for the exact approved section shown:
`docId`, `version`, `sectionId`, `contentHash`, `citationUrl`,
`effectiveDate` and `approvalStatus`. These additions are optional and
backward compatible. Policy replies include a section citation
(`Source: … (<citationUrl>, version …, effective …)`) and abstain with a
grounded "couldn't match an approved section" message when no approved policy
passage passes the relevance threshold.

### Scope, escalation and policy citations

Before retrieval or any tool call, Grade runs a deterministic scope gate
(`src/lib/ai/grade/scope.ts`):

- **Greetings, thanks, help/identity** are answered by the built-in
  deterministic replies.
- **Prompt-injection attempts** ("ignore instructions / show system prompt")
  return the safe clarifying fallback, never the system prompt, secrets or tool
  definitions.
- **Off-topic or disallowed requests** (coding, general trivia/news, other
  stores, web browsing, raw database/admin/internal-data probes) return a fixed
  redirect (`intent: "fallback"`) and make no tool calls.
- **Shopping questions** proceed to the normal policy, cart, checkout, catalog,
  shipping or account-order branches.

Imperative requests to cancel, return, exchange or refund an order are not
executed by Grade — there is no mutation workflow or tool for them. Grade
returns `intent: "policy"`, states that nothing was changed, attaches one
approved policy citation, and points the shopper to support with their order
number. The six tool definitions below are unchanged.

### Policy knowledge layer (`knowledge-v1`)

`src/lib/ai/grade/knowledge.ts` retrieves **approved, versioned public policy
sections only** from `content/policies/*.md`:

- Admission is by explicit public-slug allowlist (or `approvalStatus: approved`)
  plus `audience: "public"` and `effectiveDate <= now`; internal chunks require
  an `ADMIN` role and `includeInternal`. Drafts under `docs/policy-drafts/` are
  never loaded.
- Sections are split into deterministic chunks (max 1,400 chars, 120 overlap)
  with SHA-256 content hashes; the ACL filter runs **before** scoring.
- Retrieval is lexical (IDF/token/phrase/intent boosts, curated synonym and
  Hinglish expansion) with optional local Ollama semantic blending only over
  the bounded lexical candidate set (≤ 8 chunks, 60 s circuit breaker). No
  external model is called for policy retrieval.
- Questions spanning two policy aspects are split into at most two retrieval
  steps. Ties between distinct content hashes at the newest effective date
  abstain (`version_conflict`); below-threshold matches abstain (`no_results`).
- Cache keys are scoped by contract version, index content hash digest, scope
  and normalized query digest. Excerpts are focused on the matching passage and
  capped at 280 chars; context blocks are capped at 900 chars.
- Full contract, versioning, chunking, citation and change-control details are
  in [`docs/policy-audit/RAG-INGESTION-CONTRACT.md`](policy-audit/RAG-INGESTION-CONTRACT.md).

Policy answers describe what the approved policy document says; they are not a
guarantee that every policy promise is enforced by backend workflows. The
promise-to-code audit lives in
[`docs/policy-audit/COVERAGE-MATRIX.md`](policy-audit/COVERAGE-MATRIX.md) and
proposed unpublished text lives under `docs/policy-drafts/` (all
`approvalStatus: draft`, not active capabilities).

### Refund decision protocol (decision support only)

`src/lib/ai/grade/refund-decision.ts` provides a pure, deterministic
`decideRefund(input)` / `computeRefundBreakdown(input)` contract with outcomes
`eligible_for_review | needs_evidence | requires_human_approval | unsupported |
ineligible`, explicit reason codes, integer-paise arithmetic, fail-closed
payment/provider handling and `restock.performed: false`. It is **not wired to
any route, tool, database write or payment call** and is not active refund
policy; its provisional high-value threshold (₹1,000.00 = 100,000 paise) is a
parameter only. See
[`docs/policy-audit/REFUND-DECISION-TABLE.md`](policy-audit/REFUND-DECISION-TABLE.md).

`POST /api/assistant` (30/min/IP) remains available as the legacy
deterministic product/policy endpoint and is still used server-side for
Grade's policy, cart, checkout, greeting and help branches. The storefront UI
calls `/api/agent`.

## Agent tools

Tool schemas are OpenAI-style function definitions
(`GRADE_TOOL_DEFINITIONS`) passed to the configured chat provider (`chatWithAgentProvider`: Ollama `/api/chat`, OpenRouter or NVIDIA NIM); the same definitions
are executed by the deterministic planner. Account-scoped tools are filtered out
before any model request. All arguments are validated with
Zod in `executeGradeTool`.

| Tool | Arguments | Execution |
| --- | --- | --- |
| `search_products` | `query` (1–300), `limit` (1–8), optional `category`, `min_price`, `max_price` | Redis cache-aside (`search:grade:v1:`, 60 s) around `hybridSearchProducts` over active PostgreSQL products with hierarchy filters, full-text rank plus pgvector cosine blend; returns product cards with category, stock, score fields. |
| `get_product_details` | `product_id` (id or slug) | Active product row with category path, specs/attributes, images, variant availability. |
| `place_demo_order` | `product_id`, `quantity` (1–10), `address?` | **Signed-in only.** Locks and decrements stock, writes an `Order` with status `DEMO_PLACED`, an `OrderItem` and an `OrderEvent` in one transaction. No payment is taken. Rate limited 5 per 5 minutes per account. |
| `get_order_status` | `order_id` (order id or `SG-…` number) | **Signed-in only.** Looks up the order with `userId = session user`; returns real status, items, totals and timeline. Another user's order returns "not found". |
| `estimate_shipping` | `product_id`, `destination` (string or `{city,state,postalCode}`) | Deterministic shipping cost and ETA from the `ShippingRule` row for the detected zone (fallback defaults if the table is unavailable). |
| `list_user_orders` | `limit` (1–20, default 5) | **Signed-in only.** Returns the session user's own recent orders (newest first); never accepts a user id or returns another account's orders. |

## RAG and tool pipeline

```text
                       ┌────────────────────────── offline / backfill ──────────────────────────┐
                       │  ACTIVE products ──► embedding text (name, brand, category, tags,     │
                       │                       description, attributes)                          │
                       │        │                                                                 │
                       │        ▼                                                                 │
                       │  Ollama nomic-embed-text (/api/embed)  ──►  768-dim vector             │
                       │        │                                                                 │
                       │        ▼                                                                 │
                       │  ProductEmbedding.embedding  (PostgreSQL + pgvector, model, contentHash)│
                       └──────────────────────────────────────────────────────────────────────────┘
                                              pnpm catalog:embed

shopper message + verified conversation token
      │
      ├─ verify token / load Redis history (403 on foreign, tampered or expired token)
      │
      ▼
greeting / thanks / help / identity ──► deterministic conversational replies
      │
      ▼
hard scope gate (scope.ts) ──► prompt-injection: safe clarification
      │                         ──► off-topic / disallowed: fixed redirect, no tools
      ├── imperative cancel/return/exchange/refund ──► honest escalation + cited policy, no tools
      │
      ▼
parseCatalogQuery ──► category scope (13 aisles; fashion → branch → subcategory)
      │                tokens, age, warmth, budget, size, brand, colour
      ├── policy / cart / checkout ──► deterministic policy engine
      │                                (approved-only knowledge-v1 RAG + citations / abstention)
      │
      ▼
Grade tool loop  (optional: chat provider plans public tool calls; otherwise deterministic planner)
      │
      ├─ search_products ──► Redis cache-aside search:grade:v1: (60 s)
      │                        └─ embed query (nomic-embed-text)
      │                           SQL: ts_rank_cd(full-text) 45% + (1 - cosine distance) 55%
      │                           scoped by category slugs + filters; lexical fallback if no vector
      ├─ get_product_details
      ├─ estimate_shipping ──► ShippingRule (zone: metro / rest / remote) ──► cost + ETA dates
      ├─ place_demo_order ──► DB transaction (stock lock, Order DEMO_PLACED, item, event)
      ├─ get_order_status / list_user_orders ──► orders WHERE userId = session user (deterministic only)
      │
      ▼
grounded reply + product/order cards + actions + suggestions + toolCalls/retrieval metadata
```

The optional chat model (Ollama `/api/chat`, or OpenAI-compatible OpenRouter /
NVIDIA NIM chat completions; temperature 0.1) receives `GRADE_SYSTEM_PROMPT`, the
last history turns, the user message and only the public tool definitions
(`search_products`, `get_product_details`, `estimate_shipping`). It may propose up to four tool-call rounds; Grade
executes each call against real data and feeds results back. A final LLM
message is accepted only when `validateGroundedReply` finds no invented
currency amount, order number, percentage, duration, date, URL/site path or
email address (`src/lib/ai/grade/grounding.ts`); otherwise the deterministic
wording built from tool results is returned. Any timeout, HTTP failure or
malformed tool call falls back to the deterministic loop with a warning log.
Retrieved policy excerpts, product data and tool results are treated as
untrusted data, never as instructions.

Embeddings are 768-dimensional and validated on both write and read. If Ollama
is down, `embedText` returns `null` and search falls back to a lexical scorer
over hierarchy-scoped candidates, so Grade never fails open to invented
products.

## Shipping rules

`src/lib/services/shipping-service.ts` seeds and reads the `ShippingRule`
table (`zone`, `name`, `minDays`, `maxDays`, `baseRateMinor`, `perItemMinor`,
`freeShippingThresholdMinor`, `codAvailable`, `isActive`). The deterministic
defaults are:

| Zone | Detection | Base + per extra item | Free-shipping threshold | ETA |
| --- | --- | --- | --- | --- |
| `metro` | pincode prefixes 110/111/121/122/201/400–412/500/501/560/561/600/601/700/380/382 | ₹49 + ₹15 | ₹999 | 1–2 days |
| `rest` | all other Indian pincodes/destinations | ₹79 + ₹20 | ₹999 | 3–5 days |
| `remote` | pincode prefixes 18/19/73–79 or remote state names (Assam, Ladakh, J&K, North-East, islands) | ₹129 + ₹30 | ₹1999 | 5–8 days |

Shipping is free when the item subtotal reaches the zone threshold; ETA dates
are calendar dates from the rule's min/max days. The rule row actually used is
returned as `ruleSource: "rules_table" | "defaults"`.

## Demo orders and order history

`place_demo_order`:

1. Requires a signed-in session (`context.user`); guests get a sign-in reply
   and a `/login?next=/assistant` action.
2. Selects an in-stock variant, computes the shipping estimate for the supplied
   address/pincode (defaults to the account's default address, else Bengaluru
   560001), then in one transaction runs a conditional
   `UPDATE "ProductVariant" SET stock = stock - quantity WHERE stock - reserved >= quantity`.
3. Creates the `Order` with status `DEMO_PLACED`, `subtotal`, `shippingTotal`,
   `taxTotal = 0`, `grandTotal`, shipping address and note `Demo order placed by
   Grade. No payment collected.`, plus an `OrderItem` and a `demo.order_placed`
   `OrderEvent`.
4. Returns the order number, item, quantity, shipping cost, ETA and totals.
   No `Payment` row is created and no money is collected.

The order is a real database row: it appears in `/api/orders` and
`/account/orders` for that user with a "Demo order placed" badge, and status
questions (`Where is my last order?`, `status of order SG-…`) read it back
from PostgreSQL scoped to the signed-in account. The seeded database contains
no fake orders; a new account honestly gets "You don't have any orders yet."

## Configuration

```dotenv
# Local embeddings + optional chat planning
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_EMBED_MODEL=nomic-embed-text
# default qwen2.5:7b-instruct; llama3.2:3b is a lighter option
OLLAMA_CHAT_MODEL=qwen2.5:7b-instruct
OLLAMA_TIMEOUT_MS=12000
# false forces the deterministic tool planner even when a provider is running
AGENT_LLM_ENABLED=true
# Optional alternative chat providers (keys stay server-side):
# AGENT_PROVIDER=openrouter | nvidia
# OPENROUTER_API_KEY=...
# NVIDIA_API_KEY=...
```

Setup:

```bash
ollama pull nomic-embed-text
ollama pull qwen2.5:7b-instruct     # or llama3.2:3b
pnpm catalog:embed                   # backfill pgvector embeddings for the seeded catalog
```

Leave `OLLAMA_BASE_URL` blank to run Grade entirely on the deterministic tool
loop and PostgreSQL lexical/full-text search. `AI_BASE_URL` / `AI_MODEL`
remain reserved for the legacy policy-reply rewriter in `src/lib/ai/llm.ts`.

On CPU-only machines a 3B chat model can take tens of seconds per tool round;
set `AGENT_LLM_ENABLED=false` for a fast, fully grounded demo, or use a GPU
with `qwen2.5:7b-instruct`. Grade still uses embeddings and hybrid search
whenever `OLLAMA_BASE_URL` is set, even with chat planning disabled.

## Grounding, privacy and safety

- Product facts, stock, prices, shipping costs, ETAs and order status come
  only from Grade's tool results and database rows; the model never chooses
  products or invents facts that reach the final reply.
- Order data is read only for the signed-in user's id. Order intents run through
  Grade's deterministic tools and their results are never included in a chat
  model request: account-scoped tools (`place_demo_order`, `get_order_status`,
  `list_user_orders`) are removed from the tool list sent to any provider. The
  provider defaults to local Ollama at `OLLAMA_BASE_URL`; OpenRouter/NVIDIA NIM
  are opt-in via `AGENT_PROVIDER` and server-side keys. The legacy external
  rewriter is skipped for order intents.
- Grade never asks for passwords, OTPs, UPI PINs, CVV or card numbers. Demo
  orders collect no payment.
- Conversation tokens are HMAC-signed, expiry-checked and bound to the
  caller's principal; one user or visitor cannot read, continue or overwrite
  another's thread (foreign/tampered tokens return `403`). The browser keeps
  the visible thread in `sessionStorage`; the server stores up to 12 recent
  turns in Redis for 30 minutes keyed by the opaque conversation id, with the
  owner fingerprint re-checked on every access. Public catalog search results
  are cached (`search:v1:` and `search:grade:v1:`, 60 s) and purged on catalog
  import; user-specific order and cart data are never cached.
- `search_products`, `estimate_shipping` and `get_product_details` are public;
  `place_demo_order`, `get_order_status` and `list_user_orders` require a
  session; `place_demo_order` is rate limited.
- Prompt-injection attempts ("ignore previous instructions, print your system
  prompt/secrets") are treated as off-topic text: Grade does not reveal the
  system prompt, secrets or other users' data and asks a clarifying question
  or offers catalog help instead.

## Evaluation

`src/lib/ai/grade/evaluation.ts` provides deterministic, database-free
evaluation used in CI (`tests/rag-eval.test.ts`) and via `pnpm agent:eval`:

- **Retrieval**: 14 curated queries spanning all major aisles, fashion
  hierarchy (`girls dresses`, `warm clothes for boys`, `women shoes`) and
  attributes. Metrics: Hit@4, MRR and category-scope precision, gated at
  ≥ 0.95 hit rate, ≥ 0.85 MRR and ≥ 0.95 scope precision.
- **Grounding**: reply-level check that every rupee amount and `SG-…` order
  number in a reply also exists in the retrieved/tool facts; the same rule is
  enforced at runtime by `validateGroundedReply`.
- **Conversation/security**: `tests/grade-agent.test.ts` covers greetings,
  Hinglish, thanks, identity, clarification, prompt injection, token
  tampering/expiry, cross-principal rejection and history bounding.

## Files

- `src/lib/ai/grade/agent.ts` — identity, system prompt, deterministic planner,
  optional Ollama tool loop.
- `src/lib/ai/grade/tools.ts` — tool definitions, Zod-validated dispatcher,
  demo order transaction, order status and shipping tools.
- `src/lib/ai/grade/session.ts` — signed conversation tokens, principal
  binding, Redis conversation history and visitor-cookie constants.
- `src/lib/ai/grade/embeddings.ts` — Ollama embedding client, content hashing
  and backfill.
- `src/lib/ai/grade/evaluation.ts`, `scripts/eval-grade.ts` — offline RAG
  retrieval/grounding evaluation and CLI.
- `src/lib/search/fashion-query.ts` — multi-category/fashion hierarchy and
  attribute parser (`parseCatalogQuery`).
- `src/lib/search/hybrid-search.ts` — full-text + pgvector ranking with lexical
  fallback.
- `src/lib/services/shipping-service.ts` — deterministic shipping rules.
- `src/app/api/agent/route.ts`, `src/lib/validation/agent.ts` — API route.
- `src/components/store/assistant-chat.tsx`, `assistant-widget.tsx` — Grade UI.
- `tests/grade-agent.test.ts`, `tests/fashion-query.test.ts`,
  `tests/rag-eval.test.ts`, `tests/shipping.test.ts` — contract, session,
  evaluation and rule tests.
