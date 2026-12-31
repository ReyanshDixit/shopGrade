# ShopGrade fashion catalog

`fashion-catalog.json` is the committed, deterministic 2,400-product fashion
catalog used by the seed script (`pnpm db:seed`) and catalog import
(`pnpm catalog:import`).

- Root: `fashion`
- Branches: `men`, `women`, `boys`, `girls`
- Subcategories: `tops`, `bottoms`, `dresses`, `outerwear`, `footwear`, `accessories`
- Each product records `id`, `name`, `slug`, `brand`, `categorySlug`,
  `categoryPath`, `priceMinor`, `currency`, `images`, `description`, `stock`,
  `attributes` and size variants.

Regenerate the file with `node scripts/generate-fashion-catalog.mjs`. The output
is deterministic, so re-running the generator produces the same catalog.
