# Catalog data and import path

## Current state

The storefront ships with **1,666 dataset-backed demo listings across 13
categories** loaded from the committed file
`data/catalog/shopgrade-demo-catalog.json`. Product names, brands, descriptions,
colours and imagery are real and come from documented public datasets:

- **Amazon Berkeley Objects (ABO)** — 1,578 US marketplace listings, licensed
  **CC BY 4.0** (attribution required, changes indicated, no endorsement implied).
- **DummyJSON products** — 88 branded consumer products, licensed **MIT**
  (Copyright (c) Muhammad Ovi (Owais)).

Everything commercial is simulated in INR: price, compare-at price / discount,
rating, review count, stock, badges and weight. These values are derived
deterministically from each product's dataset source id by
`src/lib/catalog/demo-catalog.ts`, so imports are repeatable. The storefront
labels every simulated listing (`Demo catalog · simulated INR price` on cards,
"Simulated INR price" notices on the product page, cart and checkout). Full
provenance and licensing notes are in `data/catalog/README.md`.

### Provenance and purchasability

Product records carry a `catalogSource` value. The shared rules live in
`src/lib/catalog/source.ts` and are enforced by the cart and checkout services.

| Value | Meaning | Purchasable |
| --- | --- | --- |
| `DEMO` | Dataset-backed demo listing. Real names, brands, descriptions and images from a documented public dataset; simulated INR price/discount/rating/review/stock. | Yes (in this demo) |
| `SUPPLIER` | Record imported from an identified supplier feed, with supplier-authoritative price and stock. | Yes |
| `UNVERIFIED` | Manually entered or legacy record without a documented source. Visible in admin. | No |

`DEMO` is not supplier-authoritative data: it is clearly labelled simulation
backed by real product information. `SUPPLIER` is reserved for verified feeds;
no supplier importer exists yet.

## Importing and refreshing the demo catalog

```bash
pnpm db:seed         # seeds demo users/address, imports the dataset, resets Meilisearch
pnpm catalog:import  # refreshes only the catalog (no users), resets Meilisearch
```

Both commands are idempotent and safe to re-run against a local database. They
are guarded by `assertSafeSeedTarget()` (`src/lib/catalog/seed-safety.ts`), which
refuses production and non-local database hosts unless
`SEED_ALLOW_REMOTE_DATABASE=true` is set for an intentional non-production demo
database.

What the importer (`scripts/lib/catalog-import.ts`) does:

1. Validates the dataset (`validateDemoCatalog`) and upserts the 13 categories.
2. Refreshes dataset products by deterministic id (`sgc…`), base variant (`…v1`)
   and image (`…i1`). Non-order-referenced rows are replaced; rows referenced by
   `OrderItem` are updated in place so order history and foreign keys stay intact.
   Fashion apparel listings (`mens-shirts`, `womens-dresses`, `tops`, or
   shirt/dress/top names, excluding shoes, bags, jewellery and wall art) also get
   four simulated size variants (`…v-s`, `…v-m`, `…v-l`, `…v-xl`) named `S`, `M`,
   `L` and `XL` at the parent price, with deterministic per-size stock derived from
   the listing id. The base `…v1` variant is retained for existing orders. This is
   what lets the shopping assistant answer size-specific apparel questions from
   real variant rows; the size split is simulated like every other stock value.
3. Removes dataset rows that are no longer in the file (or archives them if
   order-referenced) and upserts nothing stale.
4. With cleanup enabled (default), deletes legacy synthetic `sgprod*` rows and
   archives any that are order-referenced (removing them from carts), and prunes
   old empty legacy categories that are not part of the dataset.
5. Purges Redis catalog caches (best effort).
6. Resets and re-syncs the Meilisearch index with all `ACTIVE` products in
   batches; `pnpm search:reindex` can rebuild it independently.

Controls (environment or CLI flags):

| Control | Default | Effect |
| --- | --- | --- |
| `SEED_REFRESH=false`, `--no-refresh` | refresh on | Keep existing dataset rows, only add missing ones |
| `SEED_CLEANUP_LEGACY=false`, `--no-cleanup` | cleanup on | Skip stale-dataset and legacy cleanup |
| `SEED_DATASET_PATH` | committed file | Import a different dataset file with the same schema |

After changing the JSON file, run `pnpm catalog:import` (or `pnpm db:seed`) so
PostgreSQL, Redis caches and Meilisearch stay in sync. PostgreSQL remains the
system of record; Meilisearch is a derived search index.

## Proposed supplier feed

Keep PostgreSQL as the application system of record. A supplier's reusable source
file should be CSV or JSONL, with one record per sellable variant and explicit
product-level fields. The proposed fields are:

| Field | Meaning |
| --- | --- |
| `supplier_id` | Stable supplier identifier for reconciliation |
| `product_sku` | Stable product/group SKU |
| `name`, `brand`, `description` | Supplier-authoritative product details |
| `category` | Supplier category mapped to a ShopGrade category |
| `variant_sku`, `variant_name`, `attributes` | Sellable variant identity and options |
| `currency`, `price`, `compare_at_price` | Currency code and decimal monetary values |
| `stock_on_hand` | Supplier-reported physical quantity, not a reservation count |
| `image_urls` | Supplier-authorized image locations |
| `price_observed_at`, `stock_observed_at` | Times the supplier values were observed |

Before any supplier import is implemented, confirm the supplier, data rights,
currency and tax assumptions, stock semantics, update cadence, category mapping,
and file format. An import should validate and normalize the complete file,
produce a dry-run report, reject duplicate SKUs and invalid prices/stock, then
require an explicit operator approval before transactional PostgreSQL upserts. It
must preserve order snapshots and inventory reservations, audit each applied
batch, mark accepted rows `SUPPLIER`, and never silently promote `DEMO` or
`UNVERIFIED` rows to supplier data.

For later reuse, retain the supplier file with its source and capture timestamp;
a future exporter can produce the same normalized CSV/JSONL format from
PostgreSQL. Do not treat a SQLite or other sidecar database file as a second
source of truth.

## Licensing note

The committed demo dataset uses ABO listings under **CC BY 4.0** (credit
Amazon.com and the ABO dataset authors, link to the license and indicate the
changes listed in `data/catalog/README.md`) and DummyJSON branded products under
the **MIT** license. ABO images are hotlinked from Amazon's media CDN
(`m.media-amazon.com`) and DummyJSON images from `cdn.dummyjson.com`. CC BY 4.0
and MIT cover the dataset data and images, not third-party brand names, logos or
trade dress: do not imply endorsement by Amazon, UC Berkeley or the brands shown.
Before a public production launch, keep attribution visible (or replace the
dataset and self-host images after reviewing trademark exposure) and move
commercial fields to supplier-authoritative `SUPPLIER` listings.
