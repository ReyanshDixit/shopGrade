# Catalog follow-up verification

Baseline main: `0b57f007a6a58b7751928e03f11cfaad0163c0a1` (PR #7). This pass changes only catalog records, media and price evidence, their validators and documentation. Grade, checkout, authentication and the audit platform runtime are unchanged. No live database import, external purchase, Google OAuth credential or commercial shipment occurred.

## Acceptance results

| Check | Result |
|---|---|
| Final active entries | 2,000 unique IDs and slugs |
| Source listing image membership | 2,000/2,000 (1,895 ABO, 105 DummyJSON) |
| Exact final storefront images | 2,000/2,000 HTTP 200 and decoded |
| Exact file/pixel duplicates | 0, across both source datasets |
| Equal perceptual-hash groups | 22 reviewed; legitimate variants retained |
| Source identities retired | 39 full historical records (2 new) |
| Additional price estimates | 598 net (914 → 1,512) |
| Price references | 402 groups with public sample amounts |
| Unverified price estimates | 488 retained explicitly as demonstration prices |
| Aisle corrections | 30, existing product IDs retained |
| Unit/regression tests | 403 Vitest tests; 7 offline Python media-audit tests |
| Static checks | TypeScript and ESLint |
| Live media-script smoke | 3 representative source URLs decoded |

The full media verification is committed at [image-verification-v2.json](../data/catalog/image-verification-v2.json). Image manifest SHA-256: `9f1190f7e7f23f18dc2fa31d9a65c98c594b0fb9bdae202249e4e1dea0704e14`. File hashes and normalized pixel digests reflect actual downloaded source bytes. Each of two unavailable ABO CDN URLs was resolved via the exact corresponding official archive object. Four denied DummyJSON URLs and two identical watch thumbnails were replaced by verified alternate images from the same listing. Two generic placeholder-only listings had no alternative source photo, so they were replaced by genuinely different, matching-type listings; old complete records are archived without rewriting their identities or historic order references. All eight URL repairs and both replacements have evidence in the audit.

## INR price coverage

| Aisle | Total | Source-backed estimate | Unverified demo price |
|---|---:|---:|---:|
| automotive | 50 | 36 | 14 |
| beauty-personal-care | 151 | 113 | 38 |
| books-stationery | 64 | 29 | 35 |
| electronics | 274 | 223 | 51 |
| fashion | 375 | 332 | 43 |
| furniture | 227 | 195 | 32 |
| grocery | 207 | 139 | 68 |
| health-wellness | 109 | 46 | 63 |
| home-decor | 236 | 209 | 27 |
| home-kitchen | 157 | 81 | 76 |
| pet-supplies | 45 | 37 | 8 |
| sports-fitness | 34 | 23 | 11 |
| tools-hardware | 71 | 49 | 22 |
| **Total** | **2,000** | **1,512** | **488** |

Each estimate equals an explicitly recorded comparable sample in integer paise; the importer rejects an unsupported interpolation. Price observations come from Indian retailer/manufacturer pages, with historical launch prices, MRPs and refurbished/condition-specific listings labeled where applicable. These are approximate demo-price references, not authoritative live prices, exact item quotes, verified stock, or consumer purchasing recommendations. The price audit prioritized comparable product type, size, material and condition; mismatched packs or weak references were corrected or excluded after independent review. The historic zucchini row retained its original prior estimate in archived data; its fresh replacement uses a different produce comparator.

The remaining source-unverified products include obsolete model variants, imported grocery packs, products whose pack counts or condition differ substantially from available evidence, luxury variants and regulated products. They retain the existing deterministic demonstration price rather than fabricated market provenance. To enumerate these IDs from the repo:

```sh
node -e 'const c=require("./data/catalog/shopgrade-demo-catalog.json"); for (const p of c.products.filter(p=>!p.priceEstimate)) console.log([p.id,p.category,p.name].join("\t"))'
```

## Verification and limits

- The media audit is a point-in-time observation and proves exact byte/pixel uniqueness, not exhaustive visual uniqueness or perpetual URL availability. Distinct genuine color/size/condition variants may look similar. Source attribution remains in data and docs.
- No source image binaries are committed; the storefront uses verified source URLs. A clean rerun in a new output directory can identify CDN changes. See [catalog documentation](CATALOG.md).
- An independent reviewer recomputed the URL manifest, checked source membership and 50 stored media hashes/pixel hashes, checked source-backed price/category invariants, and reviewed rejected comparables; passing structural tests cannot establish that every estimate is an exact market valuation.
- To apply to a disposable local database, review configuration and run `pnpm catalog:import`. Do not point the seed/import at a live production database. Google OAuth remains configurable by the owner and has not been live-tested.
- Production inventory, supplier-authorized media, prices and payments require real operator data. No claim of production readiness.
