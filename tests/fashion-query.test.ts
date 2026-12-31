import { describe, expect, it } from "vitest";
import { parseCatalogQuery, parseFashionQuery } from "@/lib/search/fashion-query";
import {
  FASHION_BRANCHES,
  fashionCategorySlugsForBranch,
} from "@/lib/catalog/catalog";

describe("parseCatalogQuery fashion hierarchy", () => {
  it("maps 'fashion' to the full tree (root, branches and every real leaf)", () => {
    const intent = parseCatalogQuery("fashion");
    expect(intent.isFashion).toBe(true);
    expect(intent.root).toBe(true);
    expect(intent.categoryPath).toBe("fashion");
    expect(intent.categorySlugs).toContain("fashion");
    for (const branch of FASHION_BRANCHES) {
      expect(intent.categorySlugs).toEqual(expect.arrayContaining(fashionCategorySlugsForBranch(branch)));
    }
    expect(intent.categorySlugs.some((slug) => slug.startsWith("__no_products__"))).toBe(false);
    expect(new Set(intent.categorySlugs).size).toBe(27);
  });

  it("filters 'boys clothes' to the Boys branch only", () => {
    const intent = parseCatalogQuery("boys clothes");
    expect(intent.categoryPath).toBe("fashion/boys");
    expect(intent.branches).toEqual(["boys"]);
    expect(intent.categorySlugs.length).toBeGreaterThan(0);
    expect(intent.categorySlugs.every((slug) => slug === "boys" || slug.startsWith("boys-"))).toBe(true);
    expect(intent.tokens).not.toContain("boys");
    expect(intent.tokens).not.toContain("clothes");
  });

  it("filters 'girls dresses' to Girls > Dresses", () => {
    const intent = parseCatalogQuery("girls dresses");
    expect(intent.categoryPath).toBe("fashion/girls/dresses");
    expect(intent.categorySlugs).toEqual(["girls-dresses"]);
  });

  it("does not fabricate a Men/Boys dresses category", () => {
    for (const query of ["men dresses", "boys dresses"]) {
      const intent = parseCatalogQuery(query);
      expect(intent.categorySlugs.length).toBeGreaterThan(0);
      expect(intent.categorySlugs.every((slug) => slug.startsWith("__no_products__"))).toBe(true);
    }
  });

  it("understands 'warm jacket for a 10-year-old boy'", () => {
    const intent = parseCatalogQuery("warm jacket for a 10-year-old boy");
    expect(intent.branches).toEqual(["boys"]);
    expect(intent.subcategory).toBe("outerwear");
    expect(intent.categoryPath).toBe("fashion/boys/outerwear");
    expect(intent.categorySlugs).toEqual(["boys-outerwear"]);
    expect(intent.tokens).toEqual(expect.arrayContaining(["warm", "jacket"]));
    expect(intent.tokens).not.toContain("boy");
    expect(intent.ageYears).toBe(10);
    expect(intent.wantsWarm).toBe(true);
  });

  it("treats 'kids' as Boys + Girls and maps outerwear across both", () => {
    const outerwear = parseCatalogQuery("kids jackets");
    expect(outerwear.branches).toEqual(["boys", "girls"]);
    expect(outerwear.categorySlugs).toEqual(["boys-outerwear", "girls-outerwear"]);

    const all = parseCatalogQuery("kids clothes");
    expect(all.categorySlugs.every((slug) => slug.startsWith("boys") || slug.startsWith("girls"))).toBe(true);
  });

  it("maps a subcategory without a branch across every branch", () => {
    const intent = parseCatalogQuery("warm jacket");
    expect(intent.isFashion).toBe(true);
    expect(intent.categoryPath).toBe("fashion/*/outerwear");
    expect(intent.categorySlugs).toEqual([
      "men-outerwear",
      "women-outerwear",
      "boys-outerwear",
      "girls-outerwear",
    ]);
    expect(intent.tokens).toEqual(expect.arrayContaining(["warm", "jacket"]));
  });

  it("keeps the legacy parseFashionQuery export working", () => {
    expect(parseFashionQuery).toBe(parseCatalogQuery);
  });
});

describe("parseCatalogQuery across the full catalog", () => {
  it("scopes aisle words to their top-level category", () => {
    for (const [query, slug] of [
      ["electronics", "electronics"],
      ["grocery items", "grocery"],
      ["home decor", "home-decor"],
      ["kitchen essentials", "home-kitchen"],
      ["furniture", "furniture"],
      ["beauty products", "beauty-personal-care"],
      ["health supplements", "health-wellness"],
      ["sports gear", "sports-fitness"],
      ["pet supplies", "pet-supplies"],
      ["books", "books-stationery"],
      ["automotive", "automotive"],
      ["tools", "tools-hardware"],
    ] as const) {
      const intent = parseCatalogQuery(query);
      expect(intent.categorySlugs, query).toEqual([slug]);
      expect(intent.rootCategory, query).toBe(slug);
      expect(intent.isFashion, query).toBe(false);
    }
  });

  it("maps common product nouns to an aisle and keeps brand tokens", () => {
    const headphones = parseCatalogQuery("best headphones");
    expect(headphones.categorySlugs).toEqual(["electronics"]);
    expect(headphones.tokens).toEqual(["headphones"]);

    const shoes = parseCatalogQuery("nike shoes for men");
    expect(shoes.isFashion).toBe(true);
    expect(shoes.branches).toEqual(["men"]);
    expect(shoes.subcategory).toBe("footwear");
    expect(shoes.categoryPath).toBe("fashion/men/footwear");
    expect(shoes.categorySlugs).toEqual(["men-footwear"]);
    expect(shoes.tokens).toContain("nike");
    expect(shoes.tokens).not.toContain("men");

    const coffee = parseCatalogQuery("coffee");
    expect(coffee.categorySlugs).toEqual(["grocery"]);
  });

  it("keeps 'electronics accessories' in Electronics instead of fashion accessories", () => {
    const intent = parseCatalogQuery("electronics accessories");
    expect(intent.isFashion).toBe(false);
    expect(intent.categorySlugs).toEqual(["electronics"]);
  });

  it("leaves non-category queries unscoped", () => {
    const intent = parseCatalogQuery("blue");
    expect(intent.isFashion).toBe(false);
    expect(intent.isScoped).toBe(false);
    expect(intent.categorySlugs).toEqual([]);
    expect(intent.tokens).toEqual(["blue"]);
    expect(parseCatalogQuery("   ").categorySlugs).toEqual([]);
  });
});
