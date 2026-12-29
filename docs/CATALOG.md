# Catalog data and import path

## Current state

The seed creates synthetic demo listings. Their names, brands, descriptions, prices, compare-at prices, inventory, images and ratings are not authoritative and must not be offered for sale. Product records carry a `catalogSource` value:

- `DEMO`: generated simulation data.
- `UNVERIFIED`: manually entered or legacy data without a verified supplier source.
- `SUPPLIER`: intended for records imported from an identified supplier feed.

The application does not currently implement a supplier importer or a catalog exporter. No real catalog has been imported.

## Proposed reusable feed

Keep PostgreSQL as the application system of record. A supplier's reusable source file should be CSV or JSONL, with one record per sellable variant and explicit product-level fields. The proposed fields are:

| Field | Meaning |
| --- | --- |
| `supplier_id` | Stable supplier identifier for reconciliation |
| `product_sku` | Stable product/group SKU |
| `name`, `brand`, `description` | Supplier-authoritative product details |
| `category` | Supplier category mapped to a shopGrade category |
| `variant_sku`, `variant_name`, `attributes` | Sellable variant identity and options |
| `currency`, `price`, `compare_at_price` | Currency code and decimal monetary values |
| `stock_on_hand` | Supplier-reported physical quantity, not a reservation count |
| `image_urls` | Supplier-authorized image locations |
| `price_observed_at`, `stock_observed_at` | Times the supplier values were observed |

Before any import is implemented, confirm the supplier, data rights, currency and tax assumptions, stock semantics, update cadence, category mapping, and file format. An import should validate and normalize the complete file, produce a dry-run report, reject duplicate SKUs and invalid prices/stock, then require an explicit operator approval before transactional PostgreSQL upserts. It must preserve order snapshots and inventory reservations, audit each applied batch, and never silently mark unverified rows as supplier data.

For later reuse, retain the supplier file with its source and capture timestamp; a future exporter can produce the same normalized CSV/JSONL format from PostgreSQL. Do not treat a SQLite or other sidecar database file as a second source of truth.
