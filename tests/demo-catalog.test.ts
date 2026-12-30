import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildCatalogRows } from "../scripts/lib/catalog-import";
import {
  CATEGORY_PRICE_BANDS,
  demoImageId,
  demoVariantId,
  fnv1a,
  listingSourceLabel,
  mulberry32,
  simulateListing,
  validateDemoCatalog,
  type DemoCatalogFile,
} from "@/lib/catalog/demo-catalog";

const datasetPath = path.join(process.cwd(), "data/catalog/shopgrade-demo-catalog.json");
const dataset = JSON.parse(readFileSync(datasetPath, "utf8")) as DemoCatalogFile;

const sample = dataset.products[0]!;

describe("demo catalog dataset", () => {
  it("is structurally valid and contains more than 1000 real products", () => {
    expect(validateDemoCatalog(dataset)).toEqual([]);
    expect(dataset.products.length).toBeGreaterThanOrEqual(1000);
    expect(dataset.categories.length).toBeGreaterThanOrEqual(10);
  });

  it("covers every category and only uses documented sources", () => {
    const categorySlugs = new Set(dataset.categories.map((category) => category.slug));
    for (const product of dataset.products) {
      expect(categorySlugs.has(product.category)).toBe(true);
      expect(["abo", "dummyjson"]).toContain(product.source);
      expect(product.name.length).toBeGreaterThan(7);
      expect(product.brand.length).toBeGreaterThan(0);
      expect(product.imageUrl.startsWith("https://")).toBe(true);
    }
  });

  it("flags unknown categories and duplicate ids", () => {
    const broken: DemoCatalogFile = {
      ...dataset,
      products: [
        { ...sample, category: "not-a-category" },
        { ...sample, sourceId: "dup-1" },
        { ...sample, sourceId: "dup-2" },
      ],
    };
    const errors = validateDemoCatalog(broken);
    expect(errors.some((error) => error.includes("unknown category"))).toBe(true);
    expect(errors.some((error) => error.includes("duplicate product id"))).toBe(true);
    expect(errors.some((error) => error.includes("duplicate slug"))).toBe(true);
  });
});

describe("buildCatalogRows", () => {
  it("maps dataset products to DEMO rows with simulated INR prices and deterministic ids", () => {
    const subset: DemoCatalogFile = {
      ...dataset,
      products: dataset.products.slice(0, 3).filter((product) => product.imageUrl.includes("://")),
    };
    const categoryIds = new Map(dataset.categories.map((category, index) => [category.slug, `cat-${index}`]));
    const rows = buildCatalogRows(subset, categoryIds);
    expect(rows.products).toHaveLength(subset.products.length);
    expect(rows.variants).toHaveLength(subset.products.length);
    expect(rows.images).toHaveLength(subset.products.length);
    for (const product of rows.products) {
      expect(product.catalogSource).toBe("DEMO");
      expect(product.status).toBe("ACTIVE");
      expect(product.currency).toBe("INR");
      expect(Number(product.basePrice)).toBeGreaterThan(0);
      expect(Number(product.basePrice) % 1).toBe(0);
      expect(Math.round(Number(product.basePrice)) % 10).toBe(9);
      const specs = product.specs as Record<string, string>;
      expect(specs.Brand).toBeTruthy();
      expect(specs["Data source"]).toMatch(/dataset/i);
    }
    for (const variant of rows.variants) {
      expect(variant.id).toMatch(/^sgc[0-9a-f]{12}v1$/);
      expect(variant.stock).toBeGreaterThanOrEqual(0);
      expect(variant.isActive).toBe(true);
      expect(variant.sku).toMatch(/^SG-(ABO|DUM)-/);
    }
    for (const image of rows.images) {
      expect(image.id).toMatch(/^sgc[0-9a-f]{12}i1$/);
      expect(image.status).toBe("READY");
      expect(String(image.url)).toMatch(/^https:\/\//);
    }
  });
});

describe("simulateListing", () => {
  it("is deterministic for the same source id and varies across products", () => {
    const first = simulateListing(sample, sample.sourceCategory);
    const second = simulateListing(sample, sample.sourceCategory);
    expect(first).toEqual(second);

    const other = dataset.products.find((product) => product.id !== sample.id)!;
    const otherListing = simulateListing(other, other.sourceCategory);
    expect(
      first.priceMinor !== otherListing.priceMinor ||
        first.reviewCount !== otherListing.reviewCount ||
        first.stock !== otherListing.stock,
    ).toBe(true);
  });

  it("keeps simulated prices inside the category band and ends in a 9", () => {
    for (const product of dataset.products.slice(0, 300)) {
      const listing = simulateListing(product, product.sourceCategory);
      const [min, max] = CATEGORY_PRICE_BANDS[product.category] ?? [199, 9999];
      const rupees = listing.priceMinor / 100;
      expect(Number.isInteger(listing.priceMinor)).toBe(true);
      expect(rupees).toBeGreaterThanOrEqual(min);
      expect(rupees).toBeLessThanOrEqual(max + 10);
      expect(Math.round(rupees) % 10).toBe(9);
      if (listing.compareAtPriceMinor !== null) {
        expect(listing.compareAtPriceMinor).toBeGreaterThan(listing.priceMinor);
        expect(listing.discountPercent).toBeGreaterThan(0);
      }
      expect(Number(listing.rating)).toBeGreaterThanOrEqual(3.5);
      expect(Number(listing.rating)).toBeLessThanOrEqual(4.9);
      expect(listing.stock).toBeGreaterThanOrEqual(0);
      expect(listing.tags.length).toBeLessThanOrEqual(3);
    }
  });

  it("builds stable derived ids and labels", () => {
    expect(demoVariantId("sgc123")).toBe("sgc123v1");
    expect(demoImageId("sgc123")).toBe("sgc123i1");
    expect(listingSourceLabel("abo")).toContain("Amazon Berkeley Objects");
    expect(listingSourceLabel("dummyjson")).toContain("DummyJSON");
  });

  it("produces stable hash and PRNG sequences", () => {
    expect(fnv1a("shopgrade")).toBe(fnv1a("shopgrade"));
    expect(fnv1a("shopgrade")).not.toBe(fnv1a("shopgradf"));
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("serializes the attribution and source counts in the committed file", () => {
    const attribution = dataset.attribution as {
      abo?: { license?: string };
      dummyjson?: { license?: string };
      sourceCounts?: Record<string, number>;
    };
    expect(attribution.abo?.license).toBe("CC BY 4.0");
    expect(attribution.dummyjson?.license).toBe("MIT");
    const counts = attribution.sourceCounts ?? {};
    expect((counts.abo ?? 0) + (counts.dummyjson ?? 0)).toBe(dataset.products.length);
    const actualAbo = dataset.products.filter((product) => product.source === "abo").length;
    expect(counts.abo).toBe(actualAbo);
  });
});
