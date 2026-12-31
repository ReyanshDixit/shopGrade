# ShopGrade shopping assistant and policy library

The shopping assistant answers product, policy and order questions from ShopGrade data. It works without any external AI key: the default engine is deterministic, grounded and unit-tested. An optional OpenAI-compatible or Ollama-style model can reword replies when configured, but it never chooses products, prices, policies or orders.

## Surfaces

- `/assistant` — full-page chat with starter prompts and capability notes. Supports `?q=<message>` for deep links; the first message is sent automatically once after hydration.
- Floating widget — bottom-right "Ask assistant" button mounted in the store layout. It is hidden on `/assistant` and `/admin`, and stays hidden until the cookie banner is answered so the two floating surfaces never overlap.
- The page and widget share a single `sessionStorage` thread (`shopgrade_assistant_thread_v1`, last 24 messages) per browser tab. "New conversation" / "New chat" clears it.
- Header and footer link to `/assistant` and `/policies`.

## API contract

`POST /api/assistant` (no authentication required; rate limit 30/min/IP).

Request:

```json
{
  "message": "Show me a T-shirt in size M under ₹8,000 with good reviews",
  "conversationId": "optional-id-from-previous-response",
  "history": [
    { "role": "user", "content": "Show me a T-shirt size M under ₹8,000, best price" },
    { "role": "assistant", "content": "Here are the closest matches..." }
  ]
}
```

`message` is 1–1000 characters; `history` is optional, at most 12 messages, only `user`/`assistant` roles. The server resolves the optional session and cart summary itself; the client never sends an order id, user id or cart contents.

Response (`Cache-Control: no-store`):

```json
{
  "reply": "…",
  "intent": "product_search",
  "grounded": true,
  "aiGenerated": false,
  "products": [],
  "policies": [],
  "orders": [],
  "actions": [],
  "suggestions": [],
  "filters": { "query": "t-shirt", "size": "M", "maxPriceMinor": 800000 },
  "conversationId": "…",
  "relaxed": { "budget": true }
}
```

- Intents: `product_search`, `policy`, `order_status`, `order_history`, `cart_help`, `checkout_help`, `greeting`, `help`, `fallback`.
- Actions: `add_to_cart`, `open_product`, `open_cart`, `open_checkout`, `open_policy`, `open_search`, `open_account`, `login`.
- Every reply includes at least one suggestion unless the request failed. Malformed JSON returns `400`; rate-limited requests return `429`.

## Grounding rules

### Catalog

- Products are read from the live Prisma catalog (`CatalogProductRow`), including brand, category, rating, review count, provenance and active variants (price, stock, reserved, attributes).
- Only `DEMO` and `SUPPLIER` products are purchasable. `UNVERIFIED` listings can be shown with a clear "Not for sale" badge but never get an add-to-cart action.
- Prices are formatted from minor units in INR. Cart adds use the selected variant id through the regular cart API, so stock checks and reservations stay authoritative.
- When a request names a product type (for example `t-shirt`), rows must match that exact type. If nothing fits the size or budget, the ranking loop relaxes budget, then gender, then size, then brand — it never silently substitutes a different garment such as a dress shirt. The reply and `relaxed` field explain what was relaxed.
- Apparel listings (`mens-shirts`, `womens-dresses`, `tops`, or shirt/dress/top names, excluding shoes, bags, jewelry and wall art) get synthetic S/M/L/XL variants during import so size requests are grounded in real variant rows. The stock split is simulated and documented in [CATALOG.md](CATALOG.md).
- Follow-ups are resolved against the previous user request: "Show size L instead" replaces the size while keeping the product type, budget and category; "Show the highest rated options" switches ranking from cheapest to best rated; "cheaper ones" switches back. A fresh product request with its own query or category starts a new search.
- Hinglish phrasing such as "mujhe medium size tshirt chahiye 1000 se kam" is parsed for size, budget, category and product type.

### Policies

- Eleven markdown documents live in `content/policies/` (refund, cancellation, returns, shipping, payments, account, privacy, terms, warranty, cookies, FAQ). Each has front matter (title, category, summary, updated date, aliases, highlights) and section headings.
- `/policies` lists every document; `/policies/<slug>` renders it with a table of contents and section anchors; `/privacy` and `/terms` redirect to the canonical policy pages.
- Retrieval counts whole-word term occurrences across sections, expands question phrases ("how long" → timeline, business days, days), and returns the densest excerpt. Duration questions get an excerpt window around the actual duration sentence. Aliases resolve common names such as "money-back" to the refund policy.
- Policy answers always cite the source document and section and include `open_policy` actions; the optional LLM may reword the deterministic reply but cannot invent policy facts.

### Orders

- Order intents require a signed-in session. Order lookup is scoped by `userId`; order numbers, totals and statuses come from Prisma, and only the signed-in customer's orders can be returned.
- Guests are asked to sign in and get a `login` action. The assistant never asks for an order number plus email as an authentication factor and never reveals another account's order.
- LLM rewriting is skipped entirely for order intents so order data is not sent to an external provider.

## Optional AI provider

Set any of the following in `.env`; leave them blank to use the deterministic engine:

```dotenv
AI_BASE_URL=https://api.openai.com/v1     # or http://localhost:11434/v1 for Ollama
AI_API_KEY=                               # not needed for local Ollama
AI_MODEL=                                 # provider model name
AI_TIMEOUT_MS=12000
```

The assistant is considered AI-enabled when `AI_MODEL` and either `AI_BASE_URL` or `AI_API_KEY` are set. Only the user message, the last few history turns and a compact block of deterministic facts (matching products, cited policy excerpts, or cart/checkout facts) are sent. The provider's output is accepted only when:

- it passes basic length/content checks;
- it does not contain a rupee amount that is absent from the facts;
- it does not contain an `SG-…` order number that is absent from the facts.

Timeouts, HTTP errors, empty output or validation failures fall back to the deterministic reply with a warning log. Product cards, policy cards, order cards, actions and suggestions are always built deterministically, so an LLM outage cannot change which products or policies are shown.

## Privacy and safety

- No OTPs, UPI PINs, card numbers or passwords are requested or stored. The UI repeats this reminder under the composer.
- Order data stays server-side and is never sent to the AI provider. Product and policy prompts contain only catalog/policy fields.
- Conversations are stored only in browser `sessionStorage`; the server keeps no conversation history. `conversationId` is an opaque id used for continuity.
- Cart actions go through the existing cart API with its CSRF, rate-limit and stock checks. The assistant cannot place an order or take payment; it links to checkout.

## Files

- `src/lib/ai/query-parser.ts` — intents, sizes, budgets, Hinglish phrasing, refinement parsing.
- `src/lib/ai/catalog-search.ts` — Prisma catalog loading, ranking, relaxation, product facts.
- `src/lib/ai/order-grounding.ts` — session-scoped order lookup and status copy.
- `src/lib/ai/llm.ts` — optional provider call and grounding validator.
- `src/lib/ai/assistant-service.ts` — deterministic orchestration and reply builders.
- `src/app/api/assistant/route.ts` — validated, rate-limited POST endpoint.
- `src/lib/policies/index.ts` — policy loading, retrieval, excerpting.
- `src/components/store/assistant-chat.tsx`, `assistant-widget.tsx` — UI.
- `content/policies/*.md` — policy source of truth.
- `tests/assistant.test.ts`, `tests/policies.test.ts` — parser, ranking, relaxation, LLM validation, policy retrieval.

## Limitations

- Intent and entity parsing is rule-based; unusual phrasing can fall back to generic search or help suggestions.
- Ratings, review counts, stock and apparel size variants in the demo catalog are simulated and labelled as such; see [CATALOG.md](CATALOG.md).
- The assistant does not process returns, cancellations or address changes; it explains policy and links to the relevant account or policy page.
- LLM output quality depends on the configured provider; the deterministic engine remains the source of truth.
