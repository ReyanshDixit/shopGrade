import type { CatalogSource } from "@prisma/client";

/**
 * Catalog provenance rules.
 *
 * - DEMO: dataset-backed demo listing. Product names, brands and images come
 *   from a documented public dataset; prices, discounts, ratings and stock are
 *   simulated in INR and are safe to purchase in this demo storefront.
 * - UNVERIFIED: manually entered or legacy record without a documented source.
 *   It stays visible for admins but cannot be purchased.
 * - SUPPLIER: record imported from an identified supplier feed. Purchasable.
 */
export const CATALOG_SOURCES = [
  "DEMO",
  "UNVERIFIED",
  "SUPPLIER",
] as const satisfies readonly CatalogSource[];

export function isPurchasableSource(source: CatalogSource): boolean {
  return source === "DEMO" || source === "SUPPLIER";
}

export function isSimulatedCatalogSource(source: CatalogSource): boolean {
  return source !== "SUPPLIER";
}

export function catalogSourceLabel(source: CatalogSource): string {
  switch (source) {
    case "DEMO":
      return "Demo catalog · simulated INR price";
    case "SUPPLIER":
      return "Supplier feed";
    case "UNVERIFIED":
      return "Unverified listing";
  }
}

export function catalogSourceShortLabel(source: CatalogSource): string {
  switch (source) {
    case "DEMO":
      return "Demo";
    case "SUPPLIER":
      return "Supplier";
    case "UNVERIFIED":
      return "Unverified";
  }
}

export const LISTING_NOT_PURCHASABLE_MESSAGE =
  "This listing is not available for purchase until its catalog source is verified";
