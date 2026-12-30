import { describe, expect, it } from "vitest";
import {
  CATALOG_SOURCES,
  LISTING_NOT_PURCHASABLE_MESSAGE,
  catalogSourceLabel,
  catalogSourceShortLabel,
  isPurchasableSource,
  isSimulatedCatalogSource,
} from "@/lib/catalog/source";

describe("catalog provenance rules", () => {
  it("lists every provenance source", () => {
    expect([...CATALOG_SOURCES]).toEqual(["DEMO", "UNVERIFIED", "SUPPLIER"]);
  });

  it("allows dataset-backed DEMO and verified SUPPLIER listings to be purchased", () => {
    expect(isPurchasableSource("DEMO")).toBe(true);
    expect(isPurchasableSource("SUPPLIER")).toBe(true);
    expect(isPurchasableSource("UNVERIFIED")).toBe(false);
  });

  it("flags simulated vs supplier-authoritative listings", () => {
    expect(isSimulatedCatalogSource("DEMO")).toBe(true);
    expect(isSimulatedCatalogSource("UNVERIFIED")).toBe(true);
    expect(isSimulatedCatalogSource("SUPPLIER")).toBe(false);
  });

  it("labels sources for storefront and search surfaces", () => {
    expect(catalogSourceLabel("DEMO")).toBe("Demo catalog · simulated INR price");
    expect(catalogSourceLabel("SUPPLIER")).toBe("Supplier feed");
    expect(catalogSourceLabel("UNVERIFIED")).toBe("Unverified listing");
    expect(catalogSourceShortLabel("DEMO")).toBe("Demo");
    expect(catalogSourceShortLabel("SUPPLIER")).toBe("Supplier");
    expect(catalogSourceShortLabel("UNVERIFIED")).toBe("Unverified");
    expect(LISTING_NOT_PURCHASABLE_MESSAGE).toMatch(/verified/i);
  });
});
