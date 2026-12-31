# Architecture

ShopGrade is a Next.js storefront plus a Manifest V3 Shopify audit
extension. This document describes the code as it exists; planned items are
marked unverified.

## Commerce

- Catalog: `data/catalog/fashion-catalog.json` (2,400 products,
  `categoryPath` hierarchy `fashion/{men,women,boys,girls}/{tops,bottoms,
  dresses,outerwear,footwear,accessories}`), imported via
  `scripts/import-catalog.ts` into PostgreSQL (Prisma schema in `prisma/`).
  
- Search: `src/lib/search/` — fashion query parsing
  (`fashion-query.ts`: branch/leaf/price intent), hybrid retrieval
  (`hybrid-search.ts`: keyword + vector with rank fusion), Meilisearch
  client (`meili.ts`). Offline category eval: `scripts/eval-search.mjs`,
  results in `docs/eval.md`.
- Agent "Grade": `src/lib/ai/grade/` (agent + tools: search, product
  details, demo order, order status, shipping estimate, user orders),
  grounded in retrieved catalog/order records; provider selection via env
  (Ollama default, OpenRouter/NVIDIA optional). Live provider quality is
  unverified without keys.
- Orders: `src/lib/services/order-service.ts` — user-scoped
  `listOrdersForUser` / `getOrderForUser`, fulfillment status updates,
  order events timeline. Real-time tracking:
  `GET /api/orders/[id]/stream` (SSE, auth-scoped, polls status every 3s,
  closes on terminal status or after 5 minutes).
- Auth: `src/lib/auth/` — NextAuth/Auth.js with Google OAuth
  (`auth.ts`, server-side ID-token verification in `google-token.ts`),
  HTTP-only session cookies (`session.ts`), RBAC roles customer/admin
  (`rbac.ts`); admin routes check role server-side.

## Extension

The audit extension keeps its sessionStorage audit schema and scoring
logic unchanged; commerce code must not break it.

## Deployment

`docker-compose.yml` / `infra/` define Postgres (+pgvector) and Ollama for
local development. Production deployment is unverified.
