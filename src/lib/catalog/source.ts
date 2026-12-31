import type { CatalogSource } from "@prisma/client";

/**
 * Catalog listing states.
 *
 * - DEMO: curated ShopGrade fashion catalog product. Purchasable in the demo
 *   storefront; demo orders never collect real payment.
 * - UNVERIFIED: manually entered record awaiting review. Hidden from purchase.
 * - SUPPLIER: record imported from a connected supplier feed. Purchasable.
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
      return "ShopGrade catalog";
    case "SUPPLIER":
      return "Supplier listing";
    case "UNVERIFIED":
      return "Unverified listing";
  }
}

export function catalogSourceShortLabel(source: CatalogSource): string {
  switch (source) {
    case "DEMO":
      return "Catalog";
    case "SUPPLIER":
      return "Supplier";
    case "UNVERIFIED":
      return "Unverified";
  }
}

export const LISTING_NOT_PURCHASABLE_MESSAGE =
  "This listing is not available for purchase until its catalog source is verified";
