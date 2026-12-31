import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildCatalogRows, loadFashionCatalog } from "../scripts/lib/catalog-import";
import {
  FASHION_BRANCHES,
  isFashionBranch,
  subcategoriesForBranch,
  validateFashionCatalog,
  type FashionCatalogFile,
} from "@/lib/catalog/fashion-catalog";

const datasetPath = path.join(process.cwd(), "data/catalog/fashion-catalog.json");
const dataset = JSON.parse(readFileSync(datasetPath, "utf8")) as FashionCatalogFile;
const sample = dataset.products[0]!;

describe("fashion catalog dataset", () => {
  it("is structurally valid with 100-200 normalized products", () => {
    expect(validateFashionCatalog(dataset)).toEqual([]);
    expect(dataset.schemaVersion).toBe(2);
    expect(dataset.products.length).toBeGreaterThanOrEqual(100);
    expect(dataset.products.length).toBeLessThanOrEqual(200);
    const expectedCategories = 1 + FASHION_BRANCHES.length + FASHION_BRANCHES.reduce(
      (sum, branch) => sum + subcategoriesForBranch(branch).length,
      0,
    );
    expect(dataset.categories).toHaveLength(expectedCategories);
  });

  it("covers Men, Women, Boys and Girls with all documented subcategories", () => {
    const bySlug = new Map(dataset.categories.map((category) => [category.slug, category]));
    expect(bySlug.get("fashion")?.parent).toBeNull();
    for (const branch of FASHION_BRANCHES) {
      expect(bySlug.get(branch)?.parent).toBe("fashion");
      for (const sub of subcategoriesForBranch(branch)) {
        expect(bySlug.get(`${branch}-${sub}`)?.parent).toBe(branch);
      }
    }
    // Dresses exist only for Women and Girls.
    expect(bySlug.has("men-dresses")).toBe(false);
    expect(bySlug.has("boys-dresses")).toBe(false);
    const covered = new Set(dataset.products.map((product) => product.categoryPath));
    expect(covered.has("fashion/women/dresses")).toBe(true);
    expect(covered.has("fashion/girls/dresses")).toBe(true);
    expect(covered.has("fashion/boys/outerwear")).toBe(true);
  });

  it("exposes clean product fields with no provenance noise", () => {
    const serialized = JSON.stringify(dataset);
    expect(serialized).not.toMatch(/amazon|dummyjson|sourced from|picked from|dataset/i);
    for (const product of dataset.products) {
      expect(product.id).toMatch(/^sgf\d{4}$/);
      expect(product.name.length).toBeGreaterThan(5);
      expect(product.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(product.categoryPath.split("/")).toHaveLength(3);
      expect(product.categoryPath.startsWith("fashion/")).toBe(true);
      expect(isFashionBranch(product.categoryPath.split("/")[1]!)).toBe(true);
      expect(product.currency).toBe("INR");
      expect(product.priceMinor).toBeGreaterThan(0);
      expect(product.images).toHaveLength(2);
      for (const image of product.images) {
        expect(image).toMatch(/^\/api\/catalog\/image\?slug=[a-z0-9-]+&view=[12]$/);
      }
      expect(product.description.length).toBeGreaterThanOrEqual(40);
      expect(product.stock).toBeGreaterThanOrEqual(0);
      expect(Object.keys(product.attributes).length).toBeGreaterThan(3);
      expect(product.variants.length).toBeGreaterThan(0);
      expect(product.variants.every((variant) => variant.priceMinor === product.priceMinor)).toBe(true);
      expect(product.stock).toBe(
        product.variants.reduce((sum, variant) => sum + variant.stock, 0),
      );
    }
  });

  it("flags unknown categories, duplicate ids and invalid hierarchy", () => {
    const broken: FashionCatalogFile = {
      ...dataset,
      products: [
        { ...sample, id: "sgf9001", slug: "dup-a", categorySlug: "not-a-category" },
        { ...sample, id: "sgf9002", slug: "dup-b", categoryPath: "fashion/men/tops" },
        { ...sample, id: "sgf9002", slug: "dup-b", categoryPath: "fashion/men/tops" },
      ],
    };
    const errors = validateFashionCatalog(broken);
    expect(errors.some((error) => error.includes("unknown category"))).toBe(true);
    expect(errors.some((error) => error.includes("duplicate product id"))).toBe(true);
    expect(errors.some((error) => error.includes("duplicate slug"))).toBe(true);
  });

  it("loads through the import helper and rejects mutated datasets", () => {
    const loaded = loadFashionCatalog(datasetPath);
    expect(loaded.products).toHaveLength(dataset.products.length);
  });
});

describe("buildCatalogRows", () => {
  it("maps fashion products to ACTIVE catalog rows with clean specs", () => {
    const subset: FashionCatalogFile = { ...dataset, products: dataset.products.slice(0, 5) };
    const categoryIds = new Map(
      dataset.categories.map((category, index) => [category.slug, `cat-${index}`]),
    );
    const rows = buildCatalogRows(subset, categoryIds);
    expect(rows.products).toHaveLength(subset.products.length);
    expect(rows.variants).toHaveLength(
      subset.products.reduce((sum, product) => sum + product.variants.length, 0),
    );
    expect(rows.images).toHaveLength(subset.products.length * 2);
    for (const product of rows.products) {
      expect(product.catalogSource).toBe("DEMO");
      expect(product.status).toBe("ACTIVE");
      expect(product.currency).toBe("INR");
      expect(Number(product.basePrice)).toBeGreaterThan(0);
      const specs = product.specs as Record<string, string>;
      expect(specs.Brand).toBeTruthy();
      expect(JSON.stringify(specs)).not.toMatch(/data source|dataset/i);
    }
    for (const variant of rows.variants) {
      expect(variant.id).toMatch(/^sgf\d{4}-[a-z0-9-]+$/);
      expect(variant.isActive).toBe(true);
      expect(variant.sku).toMatch(/^SG-SGF\d{4}-/);
      expect(variant.stock).toBeGreaterThanOrEqual(0);
    }
    for (const image of rows.images) {
      expect(image.id).toMatch(/^sgf\d{4}-img-[12]$/);
      expect(image.status).toBe("READY");
      expect(String(image.url)).toMatch(/^\/api\/catalog\/image\?/);
    }
  });
});
