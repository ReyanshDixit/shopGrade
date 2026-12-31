# Fashion catalog and import path

## Current state

The storefront ships with a clean, normalized **2,400-product fashion catalog**
across the hierarchy:

```text
fashion
├── men      (tops, bottoms, outerwear, footwear, accessories)
├── women    (tops, bottoms, dresses, outerwear, footwear, accessories)
├── boys     (tops, bottoms, outerwear, footwear, accessories)
└── girls    (tops, bottoms, dresses, outerwear, footwear, accessories)
```

That is 27 categories: the `fashion` root, four branches and 22 leaves (dresses
exist only in Women and Girls). The committed source of truth is
`data/catalog/fashion-catalog.json`; it is generated deterministically by
`scripts/generate-fashion-catalog.mjs` and validated at runtime by
`src/lib/catalog/fashion-catalog.ts`.

Each product record exposes `id`, `name`, `slug`, `brand`, `categorySlug`,
`categoryPath`, `priceMinor`, `currency`, `images`, `description`, `stock`,
`attributes`, plus rating/review metadata and size variants. Product ids are
`sgf0001`–`sgf2400`.

All product records use `catalogSource = DEMO` (the only other values are
`SUPPLIER`, reserved for verified supplier feeds, and `UNVERIFIED`, which is not
purchasable). The catalog contains no marketplace provenance labels such as
"sourced from" or "picked from"; storefront labels are simply **ShopGrade
catalog** / **Supplier listing** / **Unverified listing**.

### Images

Catalog image URLs point at `/api/catalog/image?slug=<slug>&view=1|2`. The route
renders deterministic SVG artwork from the product's category, colour and name
(tops, bottoms, dresses, outerwear, footwear, accessories), so the catalog has
no third-party image hosts and works offline. The route validates the slug,
loads the active product from PostgreSQL and falls back to a slug-derived
artwork if the product is unavailable.

### What is real and what is demo

- Real in this repository: product structure, categories, variants, prices,
  stock levels in PostgreSQL, hybrid search and Grade tool results.
- Demo: the product names/colours are generated and ratings/review counts are
  deterministic demo fields, not collected reviews. The catalog is not a
  supplier-authoritative feed. See [MIGRATION.md](MIGRATION.md) for the phased
  path to real supplier data.

## Importing and refreshing

```bash
pnpm db:seed         # seeds users, shipping rules, this catalog and Meilisearch
pnpm catalog:import  # refreshes only the catalog (no users), resets Meilisearch
pnpm catalog:embed   # backfills 768-dim Ollama embeddings (needs OLLAMA_BASE_URL)
```

What the importer (`scripts/lib/catalog-import.ts`) does:

1. Validates the catalog (`validateFashionCatalog`): 100–200 products, exactly
   the 27-category tree, valid `categoryPath`/`categorySlug` pairs and no
   Men/Boys dresses, unique ids and slugs, positive prices and stock.
2. Upserts the category tree and refreshes products by deterministic id
   (`sgf…`), variant (`<id>-<size>`) and image (`<id>-img-N`). Rows referenced
   by an `OrderItem` are updated in place so order history stays intact.
3. Removes rows that are no longer in the file (or archives them when
   order-referenced), plus legacy `sgc*`/`sgprod*` catalog rows and empty legacy
   categories.
4. Purges catalog caches and resets the Meilisearch index with all `ACTIVE`
   products.
5. `pnpm catalog:embed` then hashes each active product's embedding text,
   embeds changed rows through Ollama `nomic-embed-text` and stores the vectors
   in `ProductEmbedding.embedding` (`vector(768)` via pgvector). Run it after
   every import or product edit; rows whose content hash and model are
   unchanged are skipped.

Both import commands are idempotent and guarded by `assertSafeSeedTarget()`
(`src/lib/catalog/seed-safety.ts`), which refuses production and non-local
database hosts unless `SEED_ALLOW_REMOTE_DATABASE=true` is explicitly set.

Controls (environment or CLI flags):

| Control | Default | Effect |
| --- | --- | --- |
| `SEED_REFRESH=false`, `--no-refresh` | refresh on | Keep existing catalog rows, only add missing ones |
| `SEED_CLEANUP_LEGACY=false`, `--no-cleanup` | cleanup on | Skip stale and legacy cleanup |
| `SEED_DATASET_PATH` | committed file | Import a different catalog JSON with the same schema |
| `npx tsx scripts/embed-catalog.ts --force` | hash check on | Re-embed every active product even when the content hash is fresh |

Regenerate the committed JSON after editing the generator:

```bash
node scripts/generate-fashion-catalog.mjs
pnpm catalog:import
pnpm catalog:embed
```

## Search hierarchy

`src/lib/search/fashion-query.ts` parses hierarchy and attributes:

| Query | Category intent | Slugs |
| --- | --- | --- |
| `fashion` | whole tree | `fashion` + all branches and leaves |
| `boys clothes` | Boys only | `boys`, `boys-*` |
| `girls dresses` | Girls > Dresses | `girls-dresses` |
| `men dresses` | nonexistent leaf | no products (honest empty result) |
| `warm jacket for a 10-year-old boy` | Boys > Outerwear | `boys-outerwear`, tokens `warm jacket`, age 10 |

`src/lib/search/hybrid-search.ts` runs PostgreSQL full-text ranking
(`ts_rank_cd` over name, brand, description, tags and category) blended 45/55
with pgvector cosine similarity for queries when an embedding is available. If
Ollama is not configured or fails, it falls back to a lexical scorer over
hierarchy-filtered candidates (and then to PostgreSQL full-text in the search
service). `src/lib/services/search-service.ts` uses this hybrid path as primary
when `OLLAMA_BASE_URL` is set, and Meilisearch otherwise; both have fallbacks.

## Supplier feed (future)

Keep PostgreSQL as the system of record. A supplier feed should be CSV or JSONL
with one record per sellable variant, stable supplier ids, authoritative
price/stock and image rights, and a dry-run report before any upsert. Accepted
rows must be marked `SUPPLIER`, never silently promoted from `DEMO`. The
executable phases are in [MIGRATION.md](MIGRATION.md).
