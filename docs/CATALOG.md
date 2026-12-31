# Catalog and import path

## Current state

The storefront ships with a **2,000-product catalog** in
`data/catalog/shopgrade-demo-catalog.json` across 13 top-level aisles and a
fashion subtree:

```text
fashion
├── men      (tops, bottoms, outerwear, footwear, accessories)
├── women    (tops, bottoms, dresses, outerwear, footwear, accessories)
├── boys     (tops, bottoms, outerwear, footwear, accessories)
└── girls    (tops, bottoms, dresses, outerwear, footwear, accessories)
```

Together with the 13 top-level aisles that is 39 category nodes. Dresses exist
only in Women and Girls. Product counts per aisle:

| Aisle | Products |
| --- | ---: |
| fashion | 375 |
| electronics | 274 |
| grocery | 237 |
| furniture | 210 |
| home-decor | 210 |
| home-kitchen | 155 |
| beauty-personal-care | 138 |
| health-wellness | 104 |
| sports-fitness | 77 |
| books-stationery | 64 |
| tools-hardware | 63 |
| automotive | 50 |
| pet-supplies | 43 |

## Source data

Every product keeps its authentic name, brand, description/bullets and image
URL from a documented public dataset. Provenance and attribution live in the
catalog's `attribution` block:

- **ABO (Amazon Berkeley Objects)** — 1,895 products, CC BY 4.0.
- **DummyJSON** — 105 consumer/fashion products, MIT.

Each product records `source`, `sourceId`, `sourceUrl`, `sourceCategory`,
`category` (top-level aisle), `categoryPath` (slash-joined node slugs),
`imageUrl`, `bullets`, optional `color` and `tags`.

Deterministic product ids are `sgc` + the first 12 hex characters of
`SHA-1("<source>:<sourceId>")`, preserving stable ids/slugs for the original
catalog entries.

Prices, discounts, ratings, review counts, stock, weights, tags and timestamps
are simulated deterministically per product so re-imports are reproducible.
Names, brands, descriptions and images are real dataset content, not
supplier-authoritative listings.

## Validation

`src/lib/catalog/catalog.ts` defines the Zod schema and validator used by the
importer and tests:

- exactly 2,000 products, 2,000 unique ids, slugs and source keys
- 13 top-level categories, 39 category nodes in total
- every fashion product has a valid `fashion/<branch>/<subcategory>` path and
  dresses never appear under Men or Boys
- every product has at least one image URL

Run the catalog checks with `pnpm test` (`tests/demo-catalog.test.ts` covers
these invariants).

## Import and search

`pnpm catalog:import` (and `pnpm db:seed`) calls
`scripts/lib/catalog-import.ts`:

1. Upserts the 13 aisles, fashion branches and leaves as a category tree.
2. Upserts all 2,000 products, real image rows, size variants for apparel,
   specs and deterministic commercial fields; order-referenced rows are
   updated in place and legacy `sgf`/`sgc`/`sgprod` rows no longer in the
   dataset are archived.
3. Purges Redis caches with the `product:`, `products:`, `search:`, `facets:`,
   `home:`, `categories:` and `agent:` prefixes.
4. Syncs the Meilisearch index when configured.

Search (`src/lib/search/fashion-query.ts`, generalized to `parseCatalogQuery`)
understands all 13 aisles, the fashion hierarchy, product nouns, brands,
colours, sizes, budgets and Hinglish queries. `src/lib/search/hybrid-search.ts`
combines PostgreSQL full-text with pgvector similarity (Ollama
`nomic-embed-text`) and a lexical fallback. `src/lib/services/search-service.ts`
adds faceted filters, category-subtree expansion (`resolveCategorySlugs`) and
Redis cache-aside under `search:v1:` with a short TTL, purged on import.

## Retrieval quality

`pnpm agent:eval` runs the offline evaluation suite
(`src/lib/ai/grade/evaluation.ts`) against the committed catalog and reports
hit rate, MRR and category-scope precision over aisle, fashion-hierarchy and
attribute queries. The same suite runs in `pnpm test`
(`tests/rag-eval.test.ts`) and fails below the configured thresholds.

## Regenerating

The committed JSON is the source of truth; re-run `pnpm catalog:import` to
apply it to a database. `data/catalog/fashion-catalog.json` and the old
fashion-only generator were removed. Historical migration notes are in
[docs/MIGRATION.md](MIGRATION.md); the path to supplier-authoritative data
remains: import a verified supplier feed and flip listings to `SUPPLIER`.
