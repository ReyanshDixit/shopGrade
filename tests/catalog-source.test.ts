import { describe, expect, it } from "vitest";
import {
  CATALOG_SOURCES,
  LISTING_NOT_PURCHASABLE_MESSAGE,
  catalogSourceLabel,
  catalogSourceShortLabel,
  isPurchasableSource,
  isSimulatedCatalogSource,
} from "@/lib/catalog/source";

describe("catalog listing states", () => {
  it("lists every catalog source", () => {
    expect([...CATALOG_SOURCES]).toEqual(["DEMO", "UNVERIFIED", "SUPPLIER"]);
  });

  it("allows catalog DEMO and SUPPLIER listings to be purchased", () => {
    expect(isPurchasableSource("DEMO")).toBe(true);
    expect(isPurchasableSource("SUPPLIER")).toBe(true);
    expect(isPurchasableSource("UNVERIFIED")).toBe(false);
  });

  it("flags non-supplier listings", () => {
    expect(isSimulatedCatalogSource("DEMO")).toBe(true);
    expect(isSimulatedCatalogSource("UNVERIFIED")).toBe(true);
    expect(isSimulatedCatalogSource("SUPPLIER")).toBe(false);
  });

  it("labels sources for storefront and search surfaces without provenance noise", () => {
    expect(catalogSourceLabel("DEMO")).toBe("ShopGrade catalog");
    expect(catalogSourceLabel("SUPPLIER")).toBe("Supplier listing");
    expect(catalogSourceLabel("UNVERIFIED")).toBe("Unverified listing");
    expect(catalogSourceShortLabel("DEMO")).toBe("Catalog");
    expect(catalogSourceShortLabel("SUPPLIER")).toBe("Supplier");
    expect(catalogSourceShortLabel("UNVERIFIED")).toBe("Unverified");
    expect(LISTING_NOT_PURCHASABLE_MESSAGE).toMatch(/verified/i);
    expect(catalogSourceLabel("DEMO")).not.toMatch(/simulated|dataset/i);
  });
});
