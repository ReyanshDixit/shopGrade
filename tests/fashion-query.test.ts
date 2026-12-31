import { describe, expect, it } from "vitest";
import { parseFashionQuery } from "@/lib/search/fashion-query";
import {
  FASHION_BRANCHES,
  fashionCategorySlugsForBranch,
} from "@/lib/catalog/fashion-catalog";

describe("parseFashionQuery hierarchy", () => {
  it("maps 'fashion' to the full tree (root, branches and every real leaf)", () => {
    const intent = parseFashionQuery("fashion");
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
    const intent = parseFashionQuery("boys clothes");
    expect(intent.categoryPath).toBe("fashion/boys");
    expect(intent.branches).toEqual(["boys"]);
    expect(intent.categorySlugs.length).toBeGreaterThan(0);
    expect(intent.categorySlugs.every((slug) => slug === "boys" || slug.startsWith("boys-"))).toBe(true);
    expect(intent.tokens).not.toContain("boys");
    expect(intent.tokens).not.toContain("clothes");
  });

  it("filters 'girls dresses' to Girls > Dresses", () => {
    const intent = parseFashionQuery("girls dresses");
    expect(intent.categoryPath).toBe("fashion/girls/dresses");
    expect(intent.categorySlugs).toEqual(["girls-dresses"]);
  });

  it("does not fabricate a Men/Boys dresses category", () => {
    for (const query of ["men dresses", "boys dresses"]) {
      const intent = parseFashionQuery(query);
      expect(intent.categorySlugs.length).toBeGreaterThan(0);
      expect(intent.categorySlugs.every((slug) => slug.startsWith("__no_products__"))).toBe(true);
    }
  });

  it("understands 'warm jacket for a 10-year-old boy'", () => {
    const intent = parseFashionQuery("warm jacket for a 10-year-old boy");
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
    const outerwear = parseFashionQuery("kids jackets");
    expect(outerwear.branches).toEqual(["boys", "girls"]);
    expect(outerwear.categorySlugs).toEqual(["boys-outerwear", "girls-outerwear"]);

    const all = parseFashionQuery("kids clothes");
    expect(all.categorySlugs.every((slug) => slug.startsWith("boys") || slug.startsWith("girls"))).toBe(true);
  });

  it("maps a subcategory without a branch across every branch", () => {
    const intent = parseFashionQuery("warm jacket");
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

  it("leaves non-fashion queries unbounded", () => {
    const intent = parseFashionQuery("blue");
    expect(intent.isFashion).toBe(false);
    expect(intent.categorySlugs).toEqual([]);
    expect(parseFashionQuery("   ").categorySlugs).toEqual([]);
  });
});
