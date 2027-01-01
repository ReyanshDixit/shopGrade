import { describe, expect, it } from "vitest";
import {
  buildMeiliFilter,
  buildMeiliSort,
  escapeLikePattern,
  hasActiveFilters,
  maxPageFor,
  parseProductSearchParams,
  productListingBaseParams,
  productListingHref,
} from "@/lib/search/query";
import { productSearchSchema } from "@/lib/validation/schemas";

describe("parseProductSearchParams", () => {
  it("returns defaults for empty params", () => {
    expect(parseProductSearchParams({})).toEqual({
      q: "",
      sort: "relevance",
      page: 1,
      limit: 12,
    });
  });

  it("takes the first value of repeated params and normalises casing", () => {
    const parsed = parseProductSearchParams({
      q: ["  headphones ", "ignored"],
      category: "Electronics",
      tag: "DEAL",
      minPrice: "500",
      maxPrice: "2000",
      sort: "price_asc",
      page: "2",
      limit: "24",
    });
    expect(parsed.q).toBe("headphones");
    expect(parsed.category).toBe("electronics");
    expect(parsed.tag).toBe("deal");
    expect(parsed.minPrice).toBe(500);
    expect(parsed.maxPrice).toBe(2000);
    expect(parsed.sort).toBe("price_asc");
    expect(parsed.page).toBe(2);
    expect(parsed.limit).toBe(24);
  });

  it("falls back to safe values when sort or page are invalid", () => {
    const parsed = parseProductSearchParams({
      q: "lamp",
      sort: "not-a-sort",
      page: "0",
      limit: "9999",
    });
    expect(parsed.sort).toBe("relevance");
    expect(parsed.page).toBe(1);
    expect(parsed.limit).toBe(12);
    expect(parsed.q).toBe("lamp");
  });

  it("rejects unsafe category slugs and drops them through the fallback", () => {
    const parsed = parseProductSearchParams({ category: "bad slug!" });
    expect(parsed.category).toBeUndefined();
  });
});

describe("Meilisearch query builders", () => {
  const base = productSearchSchema.parse({});

  it("always scopes to ACTIVE products and combines filters", () => {
    const filters = buildMeiliFilter({
      ...base,
      category: "electronics",
      brand: "Klyra",
      tag: "deal",
      minPrice: 500,
      maxPrice: 5000,
    });
    expect(filters).toEqual([
      'status = "ACTIVE"',
      'categorySlug = "electronics"',
      'brand = "Klyra"',
      'tags = "deal"',
      "basePrice >= 500",
      "basePrice <= 5000",
    ]);
  });

  it("escapes quotes in brand filters to prevent filter injection", () => {
    const filters = buildMeiliFilter({ ...base, brand: 'Acme" OR status = "DRAFT' });
    expect(filters[1]).toBe('brand = "Acme\\" OR status = \\"DRAFT"');
  });

  it("maps sorts and only applies relevance sort when a query exists", () => {
    expect(buildMeiliSort("price_asc", false)).toEqual(["basePrice:asc"]);
    expect(buildMeiliSort("price_desc", true)).toEqual(["basePrice:desc"]);
    expect(buildMeiliSort("rating", false)).toEqual(["rating:desc", "reviewCount:desc"]);
    expect(buildMeiliSort("newest", false)).toEqual(["createdAt:desc"]);
    expect(buildMeiliSort("relevance", true)).toBeUndefined();
    expect(buildMeiliSort("relevance", false)).toEqual(["createdAt:desc"]);
  });
});

describe("query helpers", () => {
  it("escapes LIKE wildcard characters", () => {
    expect(escapeLikePattern("50% off_sale\\now")).toBe("50\\% off\\_sale\\\\now");
  });

  it("detects active filters", () => {
    const base = productSearchSchema.parse({});
    expect(hasActiveFilters(base)).toBe(false);
    expect(hasActiveFilters({ ...base, q: "tea" })).toBe(true);
    expect(hasActiveFilters({ ...base, minPrice: 0 })).toBe(true);
    expect(hasActiveFilters({ ...base, sort: "rating" })).toBe(false);
  });

  it("computes page counts with a floor of one", () => {
    expect(maxPageFor(0, 12)).toBe(1);
    expect(maxPageFor(1, 12)).toBe(1);
    expect(maxPageFor(12, 12)).toBe(1);
    expect(maxPageFor(13, 12)).toBe(2);
    expect(maxPageFor(12000, 24)).toBe(500);
  });
});


describe("category pagination links", () => {
  it("keeps category, query filters, sort and page size on successive navigation", () => {
    const input = parseProductSearchParams({ category: "women-dresses", q: "dress", brand: "Klyra", minPrice: "499", sort: "price_asc", limit: "24" });
    const base = productListingBaseParams(input);
    const href = productListingHref(base, { page: "2" });
    const next = parseProductSearchParams(Object.fromEntries(new URL(href, "https://shopgrade.local").searchParams));
    expect(next).toEqual({ ...input, page: 2 });
    expect(productListingHref(base, { page: "3" })).toContain("page=3");
    expect(productListingHref(base, { page: "1" })).not.toContain("page=");
  });

  it("resets the current page when a filter changes", () => {
    const href = productListingHref({ category: "fashion", page: "7", limit: "24" }, { category: "men-tops" });
    expect(href).toBe("/products?category=men-tops&limit=24");
  });
});
