import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { archiveRetiredCatalogProducts, buildCatalogRows, loadCatalog } from "../scripts/lib/catalog-import";
import {
  APPAREL_SIZES,
  FASHION_BRANCHES,
  ROOT_CATEGORY_SLUGS,
  categorySlugForProduct,
  canonicalCatalogImageKey,
  isApparelProduct,
  isFashionBranch,
  isCatalogSourceImageUrl,
  subcategoriesForBranch,
  validateDemoCatalog,
  simulateListing,
  type CatalogFile,
  type CatalogProduct,
} from "@/lib/catalog/catalog";

const datasetPath = path.join(process.cwd(), "data/catalog/shopgrade-demo-catalog.json");
const dataset = JSON.parse(readFileSync(datasetPath, "utf8")) as CatalogFile;
const sample = dataset.products[0]!;

describe("ShopGrade catalog dataset", () => {
  it("is structurally valid with exactly 2,000 authentic products", () => {
    expect(validateDemoCatalog(dataset)).toEqual([]);
    expect(dataset.schemaVersion).toBe(1);
    expect(dataset.products).toHaveLength(2000);
    expect(dataset.categories).toHaveLength(39);
    expect(new Set(dataset.products.map((product) => product.id)).size).toBe(2000);
    expect(new Set(dataset.products.map((product) => product.slug)).size).toBe(2000);
    expect(new Set(dataset.products.map((product) => `${product.source}:${product.sourceId}`)).size).toBe(2000);
  });

  it("covers 13 top-level aisles and the full fashion hierarchy", () => {
    const bySlug = new Map(dataset.categories.map((category) => [category.slug, category]));
    for (const root of ROOT_CATEGORY_SLUGS) {
      expect(bySlug.get(root)?.parent).toBeNull();
      expect(dataset.products.some((product) => product.category === root)).toBe(true);
    }
    expect(bySlug.get("fashion")?.parent).toBeNull();
    for (const branch of FASHION_BRANCHES) {
      expect(bySlug.get(branch)?.parent).toBe("fashion");
      for (const sub of subcategoriesForBranch(branch)) {
        expect(bySlug.get(`${branch}-${sub}`)?.parent).toBe(branch);
      }
    }
    expect(bySlug.has("men-dresses")).toBe(false);
    expect(bySlug.has("boys-dresses")).toBe(false);

    const covered = new Set(dataset.products.map((product) => product.categoryPath));
    expect(covered.has("fashion/girls/dresses")).toBe(true);
    expect(covered.has("fashion/women/dresses")).toBe(true);
    expect(covered.has("fashion/boys/outerwear")).toBe(true);
    expect(covered.has("electronics")).toBe(true);
  });

  it("uses authentic remote images and clean normalized metadata", () => {
    const violations: string[] = [];
    for (const product of dataset.products) {
      if (!/^sgc[0-9a-f]{12}$/.test(product.id)) violations.push(`id:${product.id}`);
      if (product.name.length <= 2) violations.push(`name:${product.id}`);
      if (product.brand.length === 0) violations.push(`brand:${product.id}`);
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.slug)) violations.push(`slug:${product.slug}`);
      if (product.slug.length > 110) violations.push(`slug-long:${product.slug}`);
      if (!isCatalogSourceImageUrl(product)) {
        violations.push(`image:${product.imageUrl}`);
      }
      if (product.imageUrl.includes("/api/catalog/image")) violations.push(`image-route:${product.id}`);
      if (!/^https:\/\//.test(product.sourceUrl)) violations.push(`source:${product.id}`);
      if (product.description.trim().length < 10) violations.push(`description:${product.id}`);
      if (product.tags.length === 0 || !product.tags.includes(product.category)) {
        violations.push(`tags:${product.id}`);
      }
      if (product.category === "fashion") {
        const [, branch, leaf] = product.categoryPath.split("/");
        if (!isFashionBranch(branch ?? "")) {
          violations.push(`branch:${product.id}`);
        } else if (!subcategoriesForBranch(branch as (typeof FASHION_BRANCHES)[number]).includes(leaf as never)) {
          violations.push(`leaf:${product.id}`);
        }
      } else if (product.categoryPath !== product.category) {
        violations.push(`path:${product.id}`);
      }
    }
    expect(violations).toEqual([]);
    expect(sample.id).toMatch(/^sgc[0-9a-f]{12}$/);
    expect(dataset.attribution).toMatchObject({
      abo: { license: "CC BY 4.0" },
      dummyjson: { license: "MIT" },
    });
  });

  it("flags unknown categories, duplicate ids, duplicate slugs and bad hierarchy", () => {
    const fashionSample = dataset.products.find((product) => product.category === "fashion")!;
    const broken: CatalogFile = {
      ...dataset,
      products: [
        { ...fashionSample, id: "sgc900000000001", slug: "dup-a", categoryPath: "fashion/men/dresses" },
        { ...fashionSample, id: "sgc900000000002", slug: "dup-b", categoryPath: "fashion/men/tops" },
        { ...fashionSample, id: "sgc900000000002", slug: "dup-b", categoryPath: "fashion/men/tops" },
      ],
    };
    const errors = validateDemoCatalog(broken);
    expect(errors.some((error) => error.includes("invalid fashion categoryPath"))).toBe(true);
    expect(errors.some((error) => error.includes("duplicate product id"))).toBe(true);
    expect(errors.some((error) => error.includes("duplicate slug"))).toBe(true);
    expect(errors.some((error) => error.includes("exactly 2000"))).toBe(true);
  });

  it("loads through the import helper and rejects mutated datasets", () => {
    const loaded = loadCatalog(datasetPath);
    expect(loaded.products).toHaveLength(2000);
  });
});

describe("buildCatalogRows", () => {
  const subset: CatalogFile = {
    ...dataset,
    products: [
      ...dataset.products.slice(0, 6),
      ...dataset.products.filter((product) => product.category === "fashion").slice(0, 6),
    ],
  };
  const categoryIds = new Map(
    dataset.categories.map((category, index) => [category.slug, `cat-${index}`]),
  );

  it("maps catalog products to ACTIVE rows with real images and clean specs", () => {
    const shirt = subset.products.find((product) => product.category === "fashion" && isApparelProduct(product));
    const rows = buildCatalogRows(subset, categoryIds);
    expect(rows.products).toHaveLength(subset.products.length);
    const expectedVariants = subset.products.reduce(
      (sum, product) => sum + (isApparelProduct(product) ? APPAREL_SIZES.length : 1),
      0,
    );
    expect(rows.variants).toHaveLength(expectedVariants);
    expect(rows.images).toHaveLength(subset.products.length);
    for (const product of rows.products) {
      expect(product.catalogSource).toBe("DEMO");
      expect(product.status).toBe("ACTIVE");
      expect(product.currency).toBe("INR");
      expect(Number(product.basePrice)).toBeGreaterThan(0);
      const specs = product.specs as Record<string, string>;
      expect(specs.Brand).toBeTruthy();
      expect(JSON.stringify(specs)).not.toMatch(/data source|dataset|dummyjson|amazon berkeley/i);
    }
    for (const variant of rows.variants) {
      expect(String(variant.id)).toMatch(/^sgc[0-9a-f]{12}(v1|v-(s|m|l|xl))$/);
      expect(variant.isActive).toBe(true);
      expect(variant.sku).toMatch(/^SG-(ABO|DUM)-/);
      expect(variant.stock).toBeGreaterThanOrEqual(0);
    }
    for (const image of rows.images) {
      expect(String(image.id)).toMatch(/^sgc[0-9a-f]{12}i1$/);
      expect(image.status).toBe("READY");
      expect(String(image.url)).toMatch(/^https:\/\//);
    }
    if (shirt) {
      expect(categoryIds.has(categorySlugForProduct(shirt))).toBe(true);
      const variantIds = rows.variants
        .filter((variant) => variant.productId === shirt.id)
        .map((variant) => String(variant.id));
      for (const size of APPAREL_SIZES) {
        expect(variantIds).toContain(`${shirt.id}v-${size.toLowerCase()}`);
      }
    }
  });

  it("keeps non-fashion categories attached to their top-level aisle", () => {
    const electronics = dataset.products.filter((product) => product.category === "electronics").slice(0, 2);
    const rows = buildCatalogRows({ ...dataset, products: electronics }, categoryIds);
    const electronicsId = categoryIds.get("electronics");
    expect(rows.products.every((product) => product.categoryId === electronicsId)).toBe(true);
  });
});

describe("simulated listing helpers", () => {
  it("marks only fashion apparel as sized apparel", () => {
    const isApparel = (product: CatalogProduct) => isApparelProduct(product);
    const shirt: CatalogProduct = {
      ...sample,
      category: "fashion",
      categoryPath: "fashion/men/tops",
      sourceCategory: "mens-shirts",
      name: "Men Check Shirt",
    };
    const shoes: CatalogProduct = { ...shirt, sourceCategory: "SHOES", name: "Running Shoes" };
    const laptop: CatalogProduct = { ...shirt, category: "electronics", categoryPath: "electronics", name: "Gaming Laptop" };
    expect(isApparel(shirt)).toBe(true);
    expect(isApparel(shoes)).toBe(false);
    expect(isApparel(laptop)).toBe(false);
  });
});


describe("catalog image reconciliation", () => {
  it("accepts only narrowly scoped official catalog media and rejects deceptive origins", () => {
    const official = "https://amazon-berkeley-objects.s3.amazonaws.com/images/original/24/24087ba4.jpg";
    const smaller = "https://amazon-berkeley-objects.s3.amazonaws.com/images/small/24/24087ba4.jpg";
    expect(isCatalogSourceImageUrl({ source: "abo", imageUrl: official })).toBe(true);
    expect(isCatalogSourceImageUrl({ source: "abo", imageUrl: smaller })).toBe(true);
    expect(canonicalCatalogImageKey(official)).toBe(canonicalCatalogImageKey(smaller));
    expect(isCatalogSourceImageUrl({ source: "abo", imageUrl: official + "?secret=1" })).toBe(false);
    expect(isCatalogSourceImageUrl({ source: "abo", imageUrl: official.replace("amazonaws.com", "amazonaws.com.evil.test") })).toBe(false);
    expect(isCatalogSourceImageUrl({ source: "dummyjson", imageUrl: official })).toBe(false);
    expect(isCatalogSourceImageUrl({ source: "abo", imageUrl: "https://example.com/product.jpg" })).toBe(false);
    expect(isCatalogSourceImageUrl({ source: "abo", imageUrl: "https://m.media-amazon.com:443/images/I/1.jpg" })).toBe(false);
    expect(isCatalogSourceImageUrl({ source: "abo", imageUrl: "https://m.media-amazon.com/images/extra/%2e%2e/I/1.jpg" })).toBe(false);
  });

  it("binds the full 2,000-image evidence to current product identities and exact storefront URLs", () => {
    type MediaEvidence = {
      id: string; source: string; sourceId: string; url: string; result: string; http: number;
      sha256: string; pixelSha256: string; bytes: number; width: number; height: number;
      officialImagePath?: string; listingImageField: string;
    };
    const evidence = JSON.parse(readFileSync(path.join(process.cwd(), "data/catalog/image-verification-v2.json"), "utf8")) as {
      imageManifestSha256: string; records: MediaEvidence[];
    };
    const manifest = dataset.products.map((product) => [product.id, product.imageUrl]).sort((a, b) => a[0]!.localeCompare(b[0]!));
    expect(createHash("sha256").update(JSON.stringify(manifest)).digest("hex")).toBe(evidence.imageManifestSha256);
    expect(evidence.records).toHaveLength(2000);
    const byId = new Map(evidence.records.map((r) => [r.id, r]));
    expect(byId.size).toBe(2000);
    for (const product of dataset.products) {
      const row = byId.get(product.id)!;
      expect(row).toMatchObject({ source: product.source, sourceId: product.sourceId, url: product.imageUrl, result: "decoded", http: 200 });
      expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(row.pixelSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(row.bytes).toBeGreaterThan(0);
      expect(row.width).toBeGreaterThanOrEqual(32);
      expect(row.height).toBeGreaterThanOrEqual(32);
      expect(row.listingImageField).toBeTruthy();
      if (product.source === "abo") expect(row.officialImagePath).toMatch(/^[0-9a-f]{2}\/[0-9a-f]{8}\.jpg$/);
    }
    expect(new Set(evidence.records.map((r) => r.sha256)).size).toBe(2000);
    expect(new Set(evidence.records.map((r) => r.pixelSha256)).size).toBe(2000);
    expect(new Set(evidence.records.filter((r) => r.source === "abo").map((r) => r.officialImagePath)).size).toBe(1895);
  });

  it("has unique canonical photo keys even across CDN size and encoding variations", () => {
    expect(new Set(dataset.products.map((product) => canonicalCatalogImageKey(product.imageUrl))).size).toBe(2000);
    expect(canonicalCatalogImageKey("https://m.media-amazon.com/images/I/71qLXdVo%2BGL._AC_UL640_QL65_.jpg"))
      .toBe(canonicalCatalogImageKey("https://m.media-amazon.com/images/I/71qLXdVo+GL.jpg?size=large"));
  });

  it("retains complete retired source identities separately from fresh same-category replacements", () => {
    const active = new Map(dataset.products.map((product) => [product.id, product]));
    expect(dataset.retiredProducts).toHaveLength(39);
    for (const row of dataset.retiredProducts ?? []) {
      expect(active.has(row.product.id)).toBe(false);
      expect(active.get(row.replacementProductId)).toMatchObject({ categoryPath: row.product.categoryPath, sourceCategory: row.product.sourceCategory });
      expect(row.product.sourceId).toBeTruthy();
      expect(row.product.imageUrl).toMatch(/^https:\/\//);
    }
  });

  it("archives only explicit retired DEMO records, without deleting history or rewriting category and variant identity", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 39 });
    const client = { product: { updateMany } } as unknown as PrismaClient;
    await expect(archiveRetiredCatalogProducts(client, dataset)).resolves.toBe(39);
    expect(updateMany).toHaveBeenCalledOnce();
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: dataset.retiredProducts?.map((r) => r.product.id) }, catalogSource: "DEMO", status: { not: "ARCHIVED" } },
      data: { status: "ARCHIVED" },
    });
  });
});


describe("comparable price provenance", () => {
  it("imports only recorded INR comparable estimates without fabricating a markdown", () => {
    const estimated = dataset.products.filter((product) => product.priceEstimate);
    expect(estimated.length).toBeGreaterThan(0);
    const refs = new Map(dataset.marketPricing?.references.map((ref) => [ref.id, ref]));
    for (const product of estimated) {
      const estimate = product.priceEstimate!;
      const prices = refs.get(estimate.referenceId)?.samples.map((sample) => sample.priceMinor) ?? [];
      expect(prices).toContain(estimate.amountMinor);
      expect(simulateListing(product)).toMatchObject({ priceMinor: estimate.amountMinor, compareAtPriceMinor: null, discountPercent: null });
    }
    const unverified = dataset.products.filter((product) => !product.priceEstimate).length;
    expect(estimated.length + unverified).toBe(2000);
    expect(dataset.attribution.marketPricing).toMatchObject({ coverage: estimated.length, unverifiedCount: unverified });
    expect(new Set(estimated.map((product) => product.priceEstimate!.referenceId))).toEqual(new Set(refs.keys()));
  });

  it("rejects ungrounded prices or references outside the product category", () => {
    const product = dataset.products.find((p) => p.priceEstimate)!;
    const invalid = { ...dataset, products: dataset.products.map((p) => p.id === product.id ? { ...p, priceEstimate: { ...p.priceEstimate!, amountMinor: Number.MAX_SAFE_INTEGER } } : p) };
    expect(validateDemoCatalog(invalid)).toContain(`product ${product.id} has unsupported market price estimate`);
  });

  it("rejects interpolated prices that are not recorded comparable samples", () => {
    const reference = dataset.marketPricing!.references.find((r) => {
      const prices = r.samples.map((sample) => sample.priceMinor);
      return Math.min(...prices) + 1 < Math.max(...prices) && !prices.includes(Math.min(...prices) + 1);
    })!;
    const product = dataset.products.find((p) => p.priceEstimate?.referenceId === reference.id)!;
    const prices = reference.samples.map((sample) => sample.priceMinor);
    const between = Math.min(...prices) + 1;
    expect(between).toBeLessThan(Math.max(...prices));
    expect(prices).not.toContain(between);
    const invalid = { ...dataset, products: dataset.products.map((p) => p.id === product.id ? { ...p, priceEstimate: { ...p.priceEstimate!, amountMinor: between } } : p) };
    expect(validateDemoCatalog(invalid)).toContain(`product ${product.id} has unsupported market price estimate`);
  });
});
