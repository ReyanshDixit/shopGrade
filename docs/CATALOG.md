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
| grocery | 207 |
| furniture | 227 |
| home-decor | 236 |
| home-kitchen | 157 |
| beauty-personal-care | 151 |
| health-wellness | 109 |
| sports-fitness | 34 |
| books-stationery | 64 |
| tools-hardware | 71 |
| automotive | 50 |
| pet-supplies | 45 |

## Source data

Every active product keeps its source name, brand, description/bullets and
source-listed image URL from a documented public dataset. Source records with
no distinct genuine item image were retired rather than relabelled. Provenance and attribution live in the
catalog's `attribution` block:

- **ABO (Amazon Berkeley Objects)** — 1,895 products, CC BY 4.0.
- **DummyJSON** — 105 consumer/fashion products, MIT.

Each product records `source`, `sourceId`, `sourceUrl`, `sourceCategory`,
`category` (top-level aisle), `categoryPath` (slash-joined node slugs),
`imageUrl`, `bullets`, optional `color` and `tags`.

Deterministic product ids are `sgc` + the first 12 hex characters of
`SHA-1("<source>:<sourceId>")`, preserving stable ids/slugs for the original
catalog entries.

1,512 listings use recorded INR comparable-market sample estimates, across 402
source-supported reference groups. The remaining 488 retain their existing
deterministic demonstration prices; these are not verified market prices.
No exact same-SKU live market price is claimed. Comparable estimates never
create a synthetic compare-at price. Ratings, reviews, stock, weights, tags and
timestamps remain demonstration fields. Product metadata and media are sourced
from public datasets, not authoritative supplier listings.

## Validation

`src/lib/catalog/catalog.ts` defines the Zod schema and validator used by the
importer and tests:

- exactly 2,000 products, 2,000 unique ids, slugs and source keys
- 13 top-level categories, 39 category nodes in total
- every fashion product has a valid `fashion/<branch>/<subcategory>` path and
  dresses never appear under Men or Boys
- every active product has one distinct canonical image URL (query and CDN-size aliases do not count as different pictures)
- full retired identities are disjoint from active IDs and each replacement retains category path and source type
- every recorded estimated price equals a recorded same-aisle comparable sample, not merely any value within a price range

Run the catalog checks with `pnpm test` (`tests/demo-catalog.test.ts` covers
these invariants).

## Import and search

`pnpm catalog:import` (and `pnpm db:seed`) calls
`scripts/lib/catalog-import.ts`:

1. Upserts the 13 aisles, fashion branches and leaves as a category tree.
2. Upserts all 2,000 products, real image rows, size variants for apparel,
   specs and deterministic commercial fields; order-referenced rows are
   updated in place and explicitly retired demo rows are archived without changing their category,
   identity, variants, cart rows or order references. Unrelated legacy cleanup
   retains its existing behavior.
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


## Initial image and taxonomy reconciliation (PR #7)

The original 2,000 records had 1,896 distinct canonical URL keys: 53 duplicate
groups affected 157 products. `image-audit.json` records source matching against
the official CC BY 4.0 ABO listings archive and image metadata. All 1,895 active
ABO images map to distinct official metadata paths. 1,858 original ABO identities
are retained (70 alternate same-listing images); 37 complete old records remain
in `retiredProducts`, with separate same-type, same-category replacement source
identities. Two cross-aisle repeated image IDs were visually confirmed generic
AmazonBasics logos; the third was excluded as ambiguous. No source identity is
reused. No live database migration was executed for this audit.

68 unambiguous taxonomy mismatches (garden tools, patio furniture, wall decor
and household goods) were corrected without reassigning IDs. 80 generated
source boilerplate descriptions were replaced with the existing source name and
brand; source attribution remains in the data and these documents, not product
cards. Source imagery is not evidence of supplier stock or endorsements.

The bounded image-byte evidence and its limitations are recorded in
`image-audit.json`. Distinct source IDs or URL keys do not prove every image
has been fetched, visually verified, or that current CDN availability is
unlimited. Exact byte/pixel duplicate checks report only successfully decoded
assets. The store can safely render an unavailable-image state if a remote
source fails.

`marketPricing.references` records the public source URLs, retrieval date and
observed comparator prices. Each supported item carries a reference ID and
integer paise amount from a matching product type or title group. The estimate
uses a deterministic choice from observed comparable prices and is not a
same-SKU quote; source sample sizes, availability and product condition vary.
No unsupported price is silently promoted to a verified market price.

Category browsing uses stable PostgreSQL ordering and exact category subtree
scope. Pagination links preserve selected category, filters, sort and page
size; changing filters resets the page. Narrow explicit product-name guards
exclude accessories from plain headphone searches and non-food items from
`dog food` / `cat food` queries, while allowing explicit accessory requests.


## Full media audit and price coverage follow-up

The follow-up scanned the exact final primary asset for every active product:
2,000/2,000 HTTP 200 decodes, 2,000 distinct URL keys, file SHA-256 hashes and
normalized-pixel SHA-256 hashes. All 1,895 ABO and 105 DummyJSON asset URLs
match official source records. Two broken Amazon CDN links now use the exact
official ABO archive image, four unavailable DummyJSON primary URLs and two
exact duplicate watch thumbnails use verified same-listing alternate images.
Two generic placeholder-only grocery records were archived without rewriting
their identities and replaced by separate genuine same-type listings. The
historical PR #7 audit remains unchanged; current exact evidence is
`data/catalog/image-verification-v2.json` (including source membership,
per-item URL, byte and pixel digests, and recheck metadata).

All 22 equal perceptual-hash candidate pairs were reviewed; legitimate variants
may look similar. This is a snapshot of remote availability, not a guarantee
of perpetual CDN health or exhaustive human image review. The runtime never
silently substitutes unrelated images.

Thirty obvious taxonomy errors in the previous grocery aisle were corrected
(supplements, personal care, pet food and cleaning supplies) with stable product
identities. Existing order history and production databases were not changed.

To rerun the read-only network audit on a machine with Python 3, Pillow and
curl supporting parallel transfers, use a fresh output directory (reuse an
existing directory only to resume an interrupted audit):

```sh
python -m pip install Pillow==13.0.0
python scripts/audit-catalog-images.py --out /tmp/shopgrade-media-audit --parallel 4 --budget-seconds 1200
python scripts/test-audit-catalog-images.py
```

The audit limits parallelism, transfer size, retries/time and host scope. The
optional Pillow dependency is not used by the storefront runtime. It commits
no source image binaries. See the follow-up verification report in
`docs/CATALOG-FOLLOWUP-REPORT.md`.
