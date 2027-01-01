# ShopGrade catalog

`shopgrade-demo-catalog.json` is the committed, deterministic **2,000-product
catalog** used by the seed script (`pnpm db:seed`) and catalog import
(`pnpm catalog:import`). It replaces the earlier 160-product fashion-only file
and restores the authentic products, images and descriptions from the original
catalog alongside curated fashion coverage.

## Shape

- `schemaVersion`: `1`
- `generatedAt`: `2026-12-31`
- `categories`: 39 nodes — 13 top-level aisles plus the fashion subtree
  (`fashion` → `men`, `women`, `boys`, `girls` → `tops`, `bottoms`, `dresses`,
  `outerwear`, `footwear`, `accessories`; dresses only for Women and Girls).
- `products`: 2,000 products. Each records `id`, `name`, `slug`, `brand`,
  `category` (top-level aisle), `categoryPath` (`/`-joined node slugs),
  `description`, `bullets`, `imageUrl`, `source`, `sourceId`, `sourceUrl`,
  `sourceCategory`, optional `color` and `tags`.

## Aisle counts

| Aisle | Products |
| --- | ---: |
| Fashion (Men, Women, Boys, Girls) | 375 |
| Electronics & Accessories | 274 |
| Grocery | 237 |
| Furniture | 227 |
| Home Decor | 236 |
| Home & Kitchen | 154 |
| Beauty & Personal Care | 140 |
| Health & Wellness | 95 |
| Sports & Fitness | 34 |
| Books & Stationery | 64 |
| Tools & Hardware | 71 |
| Automotive | 50 |
| Pet Supplies | 43 |
| **Total** | **2,000** |

## IDs, images and provenance

Product ids are `sgc` + the first 12 hex characters of
`SHA-1("<source>:<sourceId>")`, so retained ids and slugs stay stable across re-imports. The 37 retired
identities are preserved verbatim in `retiredProducts` and receive `ARCHIVED`
status only if present as demo database rows; fresh entries have separate IDs.

Images are the authentic remote image URLs from the source datasets
(`m.media-amazon.com` for ABO, `cdn.dummyjson.com` for DummyJSON). The import
script stores the image URL and every product has at least one image.

Sources and attribution are recorded in the file's `attribution` block:

- **Amazon Berkeley Objects (ABO)** — 1,895 products, CC BY 4.0 (real product
  names, brands, bullet descriptions, colour when present, image URLs).
- **DummyJSON** — 105 products, MIT (real titles, descriptions and image URLs).

914 active listings have a `priceEstimate` backed by 43 comparable Indian
retail reference groups under `marketPricing`; 1,086 unmatched products keep
existing deterministic demonstration prices. Comparable amounts are prices
observed for comparable listings, not exact or live prices for the catalog SKU.
No artificial discount is displayed for a comparable estimate. Other commercial
fields remain demonstration values. See `docs/CATALOG.md` for the import path.

Regenerate/re-import with `pnpm catalog:import` (and `pnpm db:seed` for a full
local seed). The runtime validator is `src/lib/catalog/catalog.ts`.


## Image and taxonomy reconciliation (2027-01-01)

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
