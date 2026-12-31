# Migration plan: simulated storefront → real implementation

This plan records the phases used to move ShopGrade from a simulated catalog /
legacy OAuth demo to the current implementation, and the remaining phases that
turn the demo catalog into supplier-authoritative commerce data. Each completed
phase ends with an executable check; the phases are ordered so the application
stays deployable after every step.

> **Current state (2026-12-31):** the catalog is now the 2,000-product dataset
> in `data/catalog/shopgrade-demo-catalog.json` across 13 top-level aisles and
> 39 category nodes, with authentic images restored from ABO/DummyJSON. It
> supersedes the interim 160-product fashion-only generator described in the
> historical Phase 1 notes below. Grade adds signed conversation sessions,
> Redis history/search caching and the offline RAG evaluation (`pnpm agent:eval`).

## Phase 0 — Baseline and guardrails (done)

1. Confirm the baseline commit and a green CI run before touching data:
   ```bash
   git rev-parse HEAD && git status --short
   gh run list --branch main --limit 5
   ```
2. Enable the dependencies locally:
   ```bash
   docker compose up -d postgres redis meilisearch localstack
   cp .env.example .env    # then fill AUTH_SECRET (≥ 32 chars) and DATABASE_URL
   ```
3. Keep `.env`, `demo/` and generated secrets out of git (`.gitignore`). Seed
   commands refuse `NODE_ENV=production` and remote databases unless
   `SEED_ALLOW_REMOTE_DATABASE=true`.

Exit check: `pnpm typecheck && pnpm lint && pnpm test` pass on the baseline.

## Phase 1 — Schema, pgvector and clean catalog (done)

1. Migration `prisma/migrations/20261231000000_grade_agent/migration.sql`:
   - `CREATE EXTENSION IF NOT EXISTS vector`
   - adds `DEMO_PLACED` to `"OrderStatus"`
   - creates `"ProductEmbedding"` (`vector(768)`, `model`, `dimensions`,
     `contentHash`) and `"ShippingRule"` (zone, ETA days, rates in paise, free
     threshold, COD flag, active flag).
2. Switch the Compose Postgres image to `pgvector/pgvector:pg16` (existing
   PostgreSQL 16 volumes upgrade in place; the extension is created by the
   migration).
3. Replace the mixed 1,666-row dataset with the deterministic 160-product
   generator `scripts/generate-fashion-catalog.mjs` → `data/catalog/fashion-catalog.json`
   (Men/Women/Boys/Girls; 27 categories; no Men/Boys dresses), validated by
   `src/lib/catalog/fashion-catalog.ts`.
4. Rewrite the importer (`scripts/lib/catalog-import.ts`) and seed to upsert the
   `sgf*` catalog, variants and `/api/catalog/image` URLs, archive
   order-referenced legacy rows, and delete unreferenced legacy rows.
5. Remove simulated provenance copy and the old dataset module
   (`src/lib/catalog/demo-catalog.ts`, `data/catalog/shopgrade-demo-catalog.json`).

Commands:

```bash
pnpm prisma generate && pnpm prisma validate
pnpm db:migrate
pnpm db:seed
```

Exit check:

```bash
docker exec shopgrade-postgres-1 psql -U shopgrade -d shopgrade -tAc \
  "select count(*) from \"Category\"; select count(*) from \"Product\" where status='ACTIVE'; select count(*) from \"ShippingRule\";"
# current catalog: 39 category nodes (13 top-level aisles + 26 fashion nodes) | 2000 active products | 3
```

## Phase 2 — Hierarchical + hybrid search (done)

1. `src/lib/search/fashion-query.ts` maps hierarchy:
   `fashion` → whole tree, `boys clothes` → Boys only, `girls dresses` →
   Girls > Dresses, `warm jacket for a 10-year-old boy` → Boys > Outerwear with
   `warm jacket` tokens, age 10 and warmth flag.
2. `src/lib/search/hybrid-search.ts` ranks PostgreSQL full-text
   (`ts_rank_cd`, 45%) + pgvector cosine (`embedding <=> vector`, 55%) under
   hierarchy filters, with a lexical fallback when embeddings are unavailable.
3. `src/lib/services/search-service.ts` selects hybrid Postgres first when
   `OLLAMA_BASE_URL` is configured, Meilisearch otherwise, and falls back between
   them on failure.

Commands and exit check:

```bash
pnpm catalog:embed
for q in "fashion" "boys%20clothes" "girls%20dresses" "warm%20jacket%20for%20a%2010-year-old%20boy"; do
  curl -s "http://localhost:3000/api/products?q=$q&limit=4"; echo
done
```

- `fashion` → 375 active products, plus electronics (274), grocery (237) and
  the other nine aisles; 2,000 active products in total.
- `boys clothes` → only products whose category is under Boys.
- `girls dresses` → products under `girls-dresses`.
- `headphones under 2000` → electronics products within ₹2,000.
- `warm jacket for a 10-year-old boy` → top hit is the Boys warm outerwear
  jacket; backend `postgres`.

## Phase 3 — Grade agent, tools and shipping rules (done)

1. `src/lib/ai/grade/tools.ts` defines and executes the six tools
   (`search_products`, `get_product_details`, `place_demo_order`,
   `get_order_status`, `estimate_shipping`, `list_user_orders`) with
   Zod-validated arguments.
2. `src/lib/ai/grade/agent.ts` adds the Grade identity/system prompt, the
   deterministic tool planner and the optional local Ollama `/api/chat` tool
   loop with grounded-response validation and deterministic fallback.
3. `place_demo_order` writes a real `Order` (`DEMO_PLACED`) + item + event in a
   stock-locking transaction; `get_order_status` is scoped to `userId`.
4. `ShippingRule` rows are seeded by `seedShippingRules()`; estimates fall back
   to the same deterministic defaults if the table is empty.
5. `POST /api/agent` validates with Zod, enforces same-origin CSRF, rate limits
   20/min/IP and 5 demo orders per 5 minutes per account.
6. The UI (`/assistant`, widget, dashboard card) is rebranded to Grade with the
   GraduationCap icon and calls `/api/agent`.

Exit check (signed-in customer cookie jar):

```bash
curl -s -c /tmp/sg.jar -H 'Content-Type: application/json' -H 'Origin: http://localhost:3000' \
  -d '{"email":"customer@shopgrade.local","password":"ShopGrade#2026"}' \
  http://localhost:3000/api/auth/login >/dev/null
curl -s -b /tmp/sg.jar -H 'Content-Type: application/json' -H 'Origin: http://localhost:3000' \
  -d '{"message":"Place a demo order for the Blue Frock quantity 1 to 560001"}' \
  http://localhost:3000/api/agent
```

- Reply contains an `SG-…` order number, `demo_placed`, shipping and ETA, and
  "No payment was collected."
- `curl -s -b /tmp/sg.jar http://localhost:3000/api/orders` lists the order with
  status `DEMO_PLACED`.
- A second account asking for that order number gets "not found"; a guest is
  asked to sign in.

## Phase 4 — Auth.js Google OAuth, sessions and RBAC (done)

1. Add `next-auth@5.0.0-beta.32` and `jose`; configure Auth.js in
   `src/lib/auth/auth.ts` with Google as the only provider, JWT sessions
   (30 days), `pages.signIn = "/login"`, `trustHost: true`, `secret: AUTH_SECRET`.
2. Callback route: `src/app/api/auth/[...nextauth]/route.ts` →
   `/api/auth/callback/google`.
3. `signIn` callback verifies the Google ID token server-side against Google's
   JWKS (`src/lib/auth/google-token.ts`): RS256 signature, issuer, audience
   (`GOOGLE_CLIENT_ID`), expiry, `sub`/`email` presence and `email_verified`.
   It then upserts/links the local user through `upsertOAuthUser()` and rejects
   inactive accounts. `jwt`/`session` callbacks attach the local user id and
   role.
4. `getSessionUser()` accepts either the legacy password `sg_access` cookie or
   the Auth.js session cookie and always reloads the user row from PostgreSQL so
   role changes and deactivation apply immediately.
5. `src/components/store/auth-forms.tsx` renders the branded **Continue with
   Google** button with the inline official Google G and calls
   `signIn("google", { callbackUrl: "/dashboard" })` (or a sanitized `next`).
   `LogoutButton` also calls `signOut({ redirect: false })`.
6. Remove the old custom `/api/auth/oauth/google/*` routes and PKCE/state
   helpers; `GOOGLE_REDIRECT_URI` is no longer required (Auth.js derives the
   redirect URI from the request origin).
7. Add `/dashboard` (server-protected) and enforce admin RBAC server-side on
   every `/api/admin/*` route (`401`/`403`) and `/admin/*` page (`forbidden()`
   from Next.js `authInterrupts`, real HTTP `403`).

Google Cloud Console configuration:

| Environment | Authorised redirect URI |
| --- | --- |
| Development | `http://localhost:3000/api/auth/callback/google` |
| Production | `https://<your-domain>/api/auth/callback/google` |

Exit check:

```bash
# With GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET set:
curl -s http://localhost:3000/api/auth/providers
# {"google":{...,"callbackUrl":"http://localhost:3000/api/auth/callback/google"}}
# As a CUSTOMER:
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/customer.jar http://localhost:3000/admin          # 403
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/customer.jar http://localhost:3000/api/admin/metrics  # 403
```

## Phase 5 — Hardening and cleanup (done)

- Zod validation, JSON content-type checks, 1 MB body cap and same-origin CSRF
  on every `/api/*` mutation through `withApi`.
- Rate limits on `/api/auth/*`, `/api/agent`, order placement and admin routes.
- Security headers/CSP in `next.config.ts`; httpOnly session cookies.
- Browser extension manifests narrowed to `["storage", "activeTab", "scripting"]`
  with no broad `host_permissions` and no always-on content scripts; the
  collector is injected only into the active tab when a user starts an audit.
- Dead custom OAuth routes, OAuth state helpers, old dataset module and old
  catalog file removed.

Exit check: `pnpm lint && pnpm typecheck && pnpm test` and
`cd platform && pnpm --filter @shopgrade/extension test && pnpm --filter @shopgrade/extension build`.

## Phase 6 — Verification gates (run before every push)

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm smoke                 # against the running local server
pnpm e2e                   # disposable DB only
cd platform && pnpm test && pnpm typecheck && pnpm build
```

Both GitHub Actions workflows (storefront and platform) must be green on the
pushed commit. Never commit `.env`, `demo/` or secrets.

## Phase 7 — Supplier-authoritative catalog (remaining, for a real launch)

1. **Supplier feed contract.** Agree CSV/JSONL columns (stable `supplier_id`,
   `product_sku`, `variant_sku`, name/brand/description, mapped category,
   currency/price/compare-at, `stock_on_hand`, image rights, observed-at
   timestamps). Implement a dry-run importer that reports duplicate SKUs,
   unknown categories and invalid prices before writing.
2. **Import with provenance.** Upsert accepted rows as `catalogSource =
   SUPPLIER`, keep `DEMO` rows untouched, never promote `DEMO → SUPPLIER`
   without an explicit batch approval, and audit each batch. Preserve order
   snapshots and inventory reservations (update order-referenced rows in place).
3. **Real imagery.** Import approved product photography for supplier rows on
   the S3/CDN pipeline; demo catalog rows keep their authentic dataset image
   URLs from ABO/DummyJSON.
4. **Embeddings for new data.** After each supplier import run `pnpm catalog:embed`
   (or enqueue per-product embedding jobs) so search stays hybrid; verify the
   content-hash skip path keeps the run incremental.
5. **Industry-grade charts.** Publish a supplier-authoritative price/stock
   history chart set once supplier feeds are live; until then storefront cards
   and order summaries stay the only commercial surfaces.
6. **Fulfilment.** Connect real carrier rate/ETA APIs behind the existing
   `ShippingRule` interface for production zones, and reconcile Cash on Delivery
   remittances. Grade's `estimate_shipping` must keep deterministic output from
   the stored rule rows or the carrier adapter response, never an LLM estimate.
7. **Reviews and ratings.** Replace deterministic demo ratings/review counts
   with verified-purchase reviews before presenting ratings as real.
8. **Rollout.** Expand/contract migrations → run `pnpm db:migrate` as a release
   step → deploy web/worker → run the Phase 6 gates → canary a small traffic
   slice; roll back the migration only by restoring the previous release and
   forward-fixing data (migrations are forward-only).
