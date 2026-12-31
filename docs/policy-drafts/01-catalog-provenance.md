---
docId: SG-DRAFT-CATALOG-PROVENANCE
approvalStatus: draft
audience: internal
owner: pending-owner-assignment
version: draft-0.1
effectiveDate: pending-approval
sourceEvidence: docs/policy-audit/COVERAGE-MATRIX.md
---

# Draft 01 — Catalog provenance, Terms §3 and §9

> **PROPOSED — NOT ACTIVE.** This file is a draft under `docs/policy-drafts/`. It is not loaded by the policy index or served at `/policies`. Nothing here is a current promise or capability until the owner approves it and it is merged into `content/policies/`.

**Related:** OD-8 (`OWNER-DECISIONS.md`), `COVERAGE-MATRIX.md` T1/T2.

## Current text observed at base commit

- `content/policies/terms.md` §3 calls the store a "demo fashion catalog (Men, Women, Boys and Girls)".
- `terms.md` §9 says catalog descriptions/artwork are generated for the demo.
- Reality per `docs/CATALOG.md` and `README.md`: 2,000 products across 13 aisles plus the fashion subtree; names, brands, descriptions and image URLs come from Amazon Berkeley Objects (ABO) under CC BY 4.0 (1,895 products) and DummyJSON under MIT (105 products). Prices, discounts, ratings, stock and badges are deterministic demo fields (`README.md:21`). `tests/demo-catalog.test.ts` and `tests/catalog-source.test.ts` exercise catalog assumptions.

## Proposed changes (Terms)

1. **§3 Products and availability** — replace the "demo fashion catalog" sentence with text equivalent to:

   > ShopGrade lists products across multiple categories (including fashion, electronics, grocery, home, furniture, beauty, health, sports, pet supplies, automotive, tools and books). Product names, descriptions, images and brands come from third-party product datasets and brand owners. Catalog size, prices, stock and availability can change at any time and are shown on each product page. We do not claim that every listed item is available for immediate dispatch.

2. **§9 Intellectual property / dataset attribution** — replace the "generated descriptions/artwork" claim with text equivalent to:

   > Some product names, descriptions and images in this storefront originate from third-party datasets used under their licences, including Amazon Berkeley Objects (ABO) under CC BY 4.0 and DummyJSON under the MIT licence, and remain the property of their respective owners. Prices, discounts, ratings, stock and badges shown on this demonstration storefront are deterministic demo fields and may not reflect live market values. ShopGrade's own storefront design, text and software are its property. Nothing in these terms grants you rights to third-party marks or content beyond normal browsing and purchase.

3. Add a short attribution note to the catalog/about page (not to `content/policies/` unless approved) naming the dataset licences and linking to their terms. This is a content/legal task, not a code change; the owner must confirm exact attribution wording and whether any dataset has been modified.

4. Remove the word "demo" from customer-facing policy text where the storefront is presented as a real catalogue; keep internal documentation that the storefront is a demonstration deployment only if the owner confirms that framing.

## Why this matters for Grade

- Grade currently can retrieve and quote the outdated §3/§9 sentences (`searchApprovedKnowledge` → `/policies/terms#...`). It must not repeat "demo fashion catalog" or "generated artwork" as fact.
- No code change is proposed here; this is an owner/legal text change. No dataset licence file was modified.

## Approval checklist

- [ ] Owner confirms catalog provenance wording with legal/licensing review (OD-8).
- [ ] If approved, update `content/policies/terms.md`, add frontmatter (`approvalStatus: approved`, `version`, `owner`, `effectiveDate`, `sourceEvidence`, `citationUrl`), then re-run `pnpm test` + `pnpm agent:eval`.
- [ ] Do not copy this draft into `content/policies/` without the metadata above.
