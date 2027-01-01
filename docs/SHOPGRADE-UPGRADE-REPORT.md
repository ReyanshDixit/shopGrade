# ShopGrade learning storefront upgrade

Historical PR #7 snapshot. See [the catalog follow-up](CATALOG-FOLLOWUP-REPORT.md) for subsequent media and price evidence.

Baseline main: `046d03e66bad7616d6b5e15ed4ffd4d6e636e9f3`. This is a learning storefront, not a commercial release. The audit-platform subtree is unchanged.

## Implementation and verification

- Default demo checkout accepts only demo inventory, completes a zero-charge receipt, atomically consumes reserved stock and saves the owner-scoped order. Real rails require explicit non-demo mode and supplier inventory. Product row locking prevents reclassification races with admin product updates.
- Grade uses approved policy retrieval, deterministic scope and credential checks, bounded public catalog planning, account-owned order reads, persisted delivery estimates, canonical replay-safe explicit demo confirmations, and the same security boundary on both HTTP routes.
- The storefront's assistant UI is simplified. Visible messages are memory-only; authentication changes and failed identity checks reset the thread. No forbidden request is automatically replayed with prior history. The source-embedded development auth secret was replaced with a process-local random value; production requires a configured secret. Seed credentials are generated locally or configured explicitly, never printed; optional service credentials are blank in the example.
- The catalog uses 2,000 distinct canonical primary photo URLs, all matched to official ABO or DummyJSON source IDs. 37 old source records are preserved verbatim in retired metadata and explicitly archived without deleting or rewriting their historical references. No live import was executed. 68 category assignments and 80 boilerplate descriptions were corrected. Pagination maintains category and sort, stable ordering and non-overlapping pages.
- New estimates are based on 43 recorded public comparable groups for 914 products; 1,086 prices remain simulated/unverified. These are not exact live SKU quotes. See `data/catalog/image-audit.json`, `docs/CATALOG.md` and the catalog marketPricing metadata.
- The final bounded media scan attempted 495 URLs: 390 decoded successfully with distinct byte and pixel SHA hashes, including all 107 changed/replacement images. The 105 DummyJSON batch fetches were blocked/unverified; one separate sample fetched successfully, and all 105 image URLs match the official source metadata. 1,505 URLs were not byte-tested. Distinct URLs are not proof of distinct visual content across all 2,000 products.

## Local evidence

| Gate | Result |
|---|---|
| Baseline tests | 325 passed |
| Combined candidate tests | 400 passed, 41 files |
| TypeScript / ESLint | Passed |
| Local Next.js build | Passed before final isolated auth-secret hardening; hosted exact-head build required |
| Catalog retrieval evaluation | 14/14 curated queries; category-scope metrics passed |
| Conversation and security evaluation | 15/15 |
| Policy evaluation | 25 frozen cases and 3 abstentions passed |
| Refund decision-support evaluation | 20/20 |
| Policy retrieval p95 | 4.717 ms on local fixture run (not network/model latency) |
| Independent static review | Passed for simulation preview, conditional on hosted CI |

Frozen catalog SHA-256: `cdca87f60f7fb0912bb15edd8222d16d3198fc63d1a02488622edda5e9fb4e4b`.

Repeat: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm agent:eval`, `pnpm build`. Hosted integration adds a disposable database and real HTTP smoke through authentication, demo checkout, owner/outsider order, Grade policy and scope, and pagination. Local Docker/Postgres were unavailable; no hosted smoke is claimed until CI passes. Google client ID and secret examples remain blank; genuine OAuth sign-in requires operator configuration. No real payment, shipment, refund payout, paid inference, private-data external transfer or live catalog mutation was performed.
