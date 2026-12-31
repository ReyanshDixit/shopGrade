# Grade — ShopGrade Concierge

Grade is ShopGrade's shopping agent. It has its own name, icon
(`GraduationCap`) and system prompt (`GRADE_SYSTEM_PROMPT` in
`src/lib/ai/grade/agent.ts`), and answers using structured tool calls over the
live fashion catalog, deterministic shipping rules, the shopper's real orders
and the ShopGrade policy library.

Grade works without an LLM: the deterministic tool loop always calls the same
six tools the optional chat model can plan. With Ollama running,
catalog search also uses pgvector semantic similarity alongside PostgreSQL
full-text ranking.

## Surfaces

- `/assistant` — full-page "Grade · ShopGrade Concierge" chat. Supports
  `?q=<message>` deep links.
- Floating widget — bottom-right **Ask Grade** button with the GraduationCap
  icon, hidden on `/assistant` and `/admin`.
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
  "conversationId": "optional-id",
  "history": [{ "role": "user", "content": "..." }]
}
```

`message` is 1–1000 characters; `history` is at most 12 user/assistant turns.
The server resolves the session and cart from cookies — the client never sends
a user id, order id or cart contents. Rate limits: **20/min/IP** on `/api/agent`
and **5 demo orders per 5 minutes per account**, enforced inside the
`place_demo_order` tool regardless of how the request was phrased.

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
`order_history`, plus the policy/cart/checkout/greeting/help intents delegated
to the deterministic policy engine in `src/lib/ai/assistant-service.ts`.

`POST /api/assistant` (30/min/IP) remains available as the legacy
deterministic product/policy endpoint and is still used server-side for
Grade's policy, cart, checkout, greeting and help branches. The storefront UI
calls `/api/agent`.

## Agent tools

Tool schemas are OpenAI-style function definitions
(`GRADE_TOOL_DEFINITIONS`) passed to Ollama `/api/chat`; the same definitions
are executed by the deterministic planner. All arguments are validated with
Zod in `executeGradeTool`.

| Tool | Arguments | Execution |
| --- | --- | --- |
| `search_products` | `query` (1–300), `limit` (1–8) | `hybridSearchProducts` over active PostgreSQL products with hierarchy filters, full-text rank plus pgvector cosine blend; returns product cards with category, stock, score fields. |
| `get_product_details` | `product_id` (id or slug) | Active product row with category path, specs/attributes, images, variant availability. |
| `place_demo_order` | `product_id`, `quantity` (1–10), `address?` | **Signed-in only.** Locks and decrements stock, writes an `Order` with status `DEMO_PLACED`, an `OrderItem` and an `OrderEvent` in one transaction. No payment is taken. Rate limited 5 per 5 minutes per account. |
| `get_order_status` | `order_id` (order id or `SG-…` number) | **Signed-in only.** Looks up the order with `userId = session user`; returns real status, items, totals and timeline. Another user's order returns "not found". |
| `estimate_shipping` | `product_id`, `destination` (string or `{city,state,postalCode}`) | Deterministic shipping cost and ETA from the `ShippingRule` row for the detected zone (fallback defaults if the table is unavailable). |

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

shopper message
      │
      ▼
parseFashionQuery ──► hierarchy (fashion / boys / girls > dresses / boys > outerwear)
      │                tokens, age, warmth
      ├── policy / cart / checkout / greeting / help ──► deterministic policy engine (cited excerpts)
      │
      ▼
Grade tool loop  (optional: Ollama chat model plans tool calls; otherwise deterministic planner)
      │
      ├─ search_products ──► embed query (nomic-embed-text)
      │                        └─ SQL: ts_rank_cd(full-text) 45% + (1 - cosine distance) 55%
      │                           scoped by category slugs + filters; lexical fallback if no vector
      ├─ get_product_details
      ├─ estimate_shipping ──► ShippingRule (zone: metro / rest / remote) ──► cost + ETA dates
      ├─ place_demo_order ──► DB transaction (stock lock, Order DEMO_PLACED, item, event)
      └─ get_order_status ──► orders WHERE userId = session user
      │
      ▼
grounded reply + product/order cards + actions + suggestions + toolCalls/retrieval metadata
```

The optional chat model (Ollama `/api/chat`, `stream: false`, temperature 0.1)
receives `GRADE_SYSTEM_PROMPT`, the last history turns, the user message and
`GRADE_TOOL_DEFINITIONS`. It may propose up to four tool-call rounds; Grade
executes each call against real data and feeds results back. A final LLM
message is accepted only when `validateGroundedReply` finds no invented rupee
amount or order number; otherwise the deterministic wording built from tool
results is returned. Any timeout, HTTP failure or malformed tool call falls back
to the deterministic loop with a warning log.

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
# Chat provider: ollama (local default) | openrouter | nvidia (NVIDIA NIM)
AGENT_PROVIDER=ollama
OPENROUTER_API_KEY=
OPENROUTER_MODEL=qwen/qwen-2.5-7b-instruct
NVIDIA_API_KEY=
NVIDIA_MODEL=meta/llama-3.1-8b-instruct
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
- Order data is read only for the signed-in user's id, and prompts are sent
  only to the local Ollama endpoint configured in `OLLAMA_BASE_URL` (never to
  an external AI provider by Grade). The legacy external rewriter is skipped
  for order intents.
- Grade never asks for passwords, OTPs, UPI PINs, CVV or card numbers. Demo
  orders collect no payment.
- Conversations live in browser `sessionStorage`; the server stores no chat
  transcript.
- `search_products`, `estimate_shipping` and `get_product_details` are public;
  `place_demo_order` and `get_order_status` require a session and are rate
  limited.

## Files

- `src/lib/ai/grade/agent.ts` — identity, system prompt, deterministic planner,
  optional Ollama tool loop.
- `src/lib/ai/grade/tools.ts` — tool definitions, Zod-validated dispatcher,
  demo order transaction, order status and shipping tools.
- `src/lib/ai/grade/embeddings.ts` — Ollama embedding client, content hashing
  and backfill.
- `src/lib/search/fashion-query.ts` — hierarchy/attribute parser.
- `src/lib/search/hybrid-search.ts` — full-text + pgvector ranking with lexical
  fallback.
- `src/lib/services/shipping-service.ts` — deterministic shipping rules.
- `src/app/api/agent/route.ts`, `src/lib/validation/agent.ts` — API route.
- `src/components/store/assistant-chat.tsx`, `assistant-widget.tsx` — Grade UI.
- `tests/grade-agent.test.ts`, `tests/fashion-query.test.ts`,
  `tests/shipping.test.ts` — contract and rule tests.

## Multi-model providers

`src/lib/ai/grade/provider.ts` abstracts Grade's chat backend behind
`AGENT_PROVIDER=ollama|openrouter|nvidia`:

- `ollama` (default): local Ollama native `/api/chat`
  (`OLLAMA_BASE_URL`, `OLLAMA_CHAT_MODEL=qwen2.5:7b-instruct`, Q4_K_M;
  KV-cache quantization `OLLAMA_KV_CACHE_TYPE=q8_0` on the Ollama server).
- `openrouter`: OpenAI-compatible `POST https://openrouter.ai/api/v1/chat/completions`
  with `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` (override base with
  `OPENROUTER_BASE_URL`).
- `nvidia`: OpenAI-compatible NVIDIA NIM
  `POST https://integrate.api.nvidia.com/v1/chat/completions` with
  `NVIDIA_API_KEY` / `NVIDIA_MODEL` (override base with `NVIDIA_BASE_URL`).

Tool definitions are sent in OpenAI function-calling shape for
OpenRouter/NVIDIA and Ollama's native shape locally; responses are normalized
to one internal message type. `checkAgentProviderHealth()` probes
`/api/tags` (Ollama) or `/models` (OpenRouter/NVIDIA) and never returns keys.
Unconfigured provider, timeout, HTTP error, or malformed output returns null
and Grade falls back to the grounded deterministic tool loop; grounding
validation of model wording against tool facts is unchanged.

The sixth tool, `list_user_orders(limit?)`, lists only the signed-in
shopper's own orders (scoped by session user id); guests are refused and new
users see an empty list. The deterministic planner routes "my orders" /
order-history requests through it.
