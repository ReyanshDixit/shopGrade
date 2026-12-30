# ShopGrade demo catalog dataset

`shopgrade-demo-catalog.json` is the committed source used by `pnpm db:seed` and
`pnpm catalog:import` to populate the local ShopGrade storefront with real,
dataset-backed demo listings. It contains **1,666 products across 13 categories**
and 121 brands (schema version 1).

## What is real and what is simulated

| Part of the listing | Origin |
| --- | --- |
| Product name, brand, bullet-point description, colour (when available), source URL, source ID, category | Real data from the datasets below |
| Product image URL | Real product photo URL from the dataset (hotlinked, not copied) |
| Price, compare-at price / discount, rating, review count, stock, badges/tags, weight, listing date | **Simulated** deterministically in INR by `src/lib/catalog/demo-catalog.ts` |
| Specs shown on the product page | Derived from real dataset fields (brand, category, source) plus the simulated colour when present |

Simulated fields are generated from the product's `source:sourceId` hash, so
re-importing the same dataset always produces the same prices, ratings and stock.
They are demo values, never supplier-authoritative, and are labelled as simulated
throughout the storefront (`Demo catalog · simulated INR price`, "Simulated INR
price" notices on product pages, cart and checkout).

## Sources and attribution

### Amazon Berkeley Objects (ABO) — 1,582 products

- Dataset: <https://amazon-berkeley-objects.s3.amazonaws.com/index.html>
- License: **CC BY 4.0** (<https://creativecommons.org/licenses/by/4.0/>) —
  attribution required; indicate changes; no endorsement by Amazon or the
  dataset authors.
- Attribution: credit Amazon.com and the ABO dataset authors (Collins et al.,
  CVPR 2022, *ABO: Dataset and Benchmarks for Real-World 3D Object
  Understanding*). Changes made: filtered to English US listings, categories
  remapped to ShopGrade categories, duplicate brand prefixes removed, SKU-like
  titles and unusable images excluded, and all commercial fields simulated.
- Usage: US marketplace listings (real product names, brands, English bullet
  descriptions, colour when present, and product image URLs served from
  `m.media-amazon.com`).
- Trademark note: CC BY 4.0 covers the dataset, not third-party brand names,
  logos or trade dress. Do not imply endorsement by Amazon, UC Berkeley or any
  brand shown. Review trademark exposure before a public commercial launch.

### DummyJSON products — 84 products

- Dataset: <https://dummyjson.com/docs/products>
- License: **MIT** — Copyright (c) Muhammad Ovi (Owais),
  <https://github.com/Ovi/DummyJSON/blob/master/LICENSE>.
- Usage: branded consumer products only (real brand names, titles, descriptions
  and image URLs from `cdn.dummyjson.com`). Vehicles and unbranded items were
  excluded because they do not fit the storefront categories.

Exact counts and the attribution block are stored inside the JSON file under
`attribution`. The file is regenerated offline from a local copy of the ABO
listings table and the DummyJSON products endpoint; the builder script is not
part of the repository because it depends on a ~200 MB parquet download.

## Categories

`automotive`, `beauty-personal-care`, `books-stationery`, `electronics`,
`fashion`, `furniture`, `grocery`, `health-wellness`, `home-decor`,
`home-kitchen`, `pet-supplies`, `sports-fitness`, `tools-hardware`.

## Image availability

Every image URL in the file was checked with an HTTP GET before being committed.
Rows with empty/missing image IDs (8) and four SKU-like furniture titles that did
not describe a real product were removed, leaving 1,666 products. Image URLs are
remote, so the storefront needs outbound HTTPS access; `next.config.ts` CSP
allows `img-src https:` and `SafeImage` renders a fallback if a remote image fails
at runtime.

## Before a production launch

1. ABO is CC BY 4.0 (attribution and change notice required) and images are
   hotlinked from Amazon's media CDN. Keep the attribution visible, or replace
   the dataset / self-host images and confirm trademark and image rights.
2. Replace simulated prices, discounts, ratings, stock and badges with
   supplier-authoritative data imported as `SUPPLIER` listings (see
   `docs/CATALOG.md`).
3. Keep the ABO attribution and license link in any public deployment that keeps
   these listings, and do not imply endorsement by Amazon, UC Berkeley or the
   brands shown.
