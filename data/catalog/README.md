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
| Furniture | 210 |
| Home Decor | 210 |
| Home & Kitchen | 155 |
| Beauty & Personal Care | 138 |
| Health & Wellness | 104 |
| Sports & Fitness | 77 |
| Books & Stationery | 64 |
| Tools & Hardware | 63 |
| Automotive | 50 |
| Pet Supplies | 43 |
| **Total** | **2,000** |

## IDs, images and provenance

Product ids are `sgc` + the first 12 hex characters of
`SHA-1("<source>:<sourceId>")`, so ids and slugs stay stable across re-imports
and original catalog URLs keep working.

Images are the authentic remote image URLs from the source datasets
(`m.media-amazon.com` for ABO, `cdn.dummyjson.com` for DummyJSON). The import
script stores the image URL and every product has at least one image.

Sources and attribution are recorded in the file's `attribution` block:

- **Amazon Berkeley Objects (ABO)** — 1,895 products, CC BY 4.0 (real product
  names, brands, bullet descriptions, colour when present, image URLs).
- **DummyJSON** — 105 products, MIT (real titles, descriptions and image URLs).

Prices, discounts, ratings, review counts, stock, weights, tags and timestamps
are simulated deterministically from `source:sourceId` so re-imports are
reproducible. Product names, brands, descriptions and images are dataset
content, not supplier-authoritative listings. See `docs/CATALOG.md` for the
import path and validator.

Regenerate/re-import with `pnpm catalog:import` (and `pnpm db:seed` for a full
local seed). The runtime validator is `src/lib/catalog/catalog.ts`.
