/**
 * Deterministic helpers for the ShopGrade demo catalog.
 *
 * Real product names, brands, descriptions and image URLs come from documented
 * public datasets (see data/catalog/README.md). Everything that looks like
 * commercial data — price, compare-at price, rating, review count, stock and
 * badges — is simulated deterministically from the product's source id so that
 * re-imports always produce identical listings. These values are demo data and
 * are never supplier-authoritative.
 */

export type DemoCatalogSource = "abo" | "dummyjson";

export interface DemoCatalogCategory {
  slug: string;
  name: string;
  description: string;
}

export interface DemoCatalogProduct {
  source: DemoCatalogSource;
  sourceId: string;
  name: string;
  brand: string;
  category: string;
  sourceCategory: string;
  bullets: string[];
  color: string | null;
  imageUrl: string;
  sourceUrl: string;
  slug: string;
  id: string;
  description: string;
}

export interface DemoCatalogFile {
  schemaVersion: number;
  generatedAt: string;
  attribution: Record<string, unknown>;
  categories: DemoCatalogCategory[];
  products: DemoCatalogProduct[];
}

export interface SimulatedListing {
  priceMinor: number;
  compareAtPriceMinor: number | null;
  discountPercent: number | null;
  rating: string;
  reviewCount: number;
  stock: number;
  weightGrams: number;
  tags: string[];
  createdAt: Date;
}

const SIMULATION_EPOCH_MS = Date.parse("2026-12-20T12:00:00.000Z");

/** Simulated INR price bands (in whole rupees) per category slug. */
export const CATEGORY_PRICE_BANDS: Record<string, readonly [number, number]> = {
  electronics: [399, 24999],
  fashion: [299, 14999],
  furniture: [1499, 59999],
  "home-decor": [299, 19999],
  "home-kitchen": [149, 14999],
  grocery: [49, 2499],
  "beauty-personal-care": [99, 3499],
  "health-wellness": [149, 4999],
  "sports-fitness": [299, 9999],
  "pet-supplies": [149, 4999],
  "books-stationery": [49, 2499],
  automotive: [199, 8999],
  "tools-hardware": [129, 9999],
};

const DISCOUNT_PERCENTAGES = [10, 15, 20, 25, 30, 35, 40, 45, 50] as const;

export function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const APPAREL_SIZES = ["S", "M", "L", "XL"] as const;
export type ApparelSize = (typeof APPAREL_SIZES)[number];

export function demoVariantId(productId: string): string {
  return `${productId}v1`;
}

/** Deterministic variant id for a simulated apparel size (for example `sgc...v-m`). */
export function demoSizeVariantId(productId: string, size: ApparelSize | string): string {
  return `${productId}v-${size.toLowerCase()}`;
}

const APPAREL_SOURCE_CATEGORIES = new Set(["mens-shirts", "womens-dresses", "tops"]);
const APPAREL_NAME_PATTERN = /\b(t-?shirts?|polo\s+shirts?|shirts?|tee|hoodies?|sweatshirts?|jeans?|trousers?|shorts|jackets?|sweaters?|cardigans?|dresses)\b/i;
const NON_APPAREL_NAME_PATTERN = /\b(shoes?|sandals?|heels?|pumps?|sneakers?|trainers?|loafers?|boots?|bags?|wallets?|watches?|glasses|sunglasses|jewel(?:le)?ry|earrings?|necklaces?|pendants?|rings?|wall\s+art|skirt\s+length|bed\s+skirt)\b/i;

/**
 * Apparel products get simulated size variants so shoppers can pick S/M/L/XL.
 * Only dataset products that are clearly wearable tops/dresses are matched;
 * shoes, bags, jewellery and home items are deliberately excluded.
 */
export function isApparelProduct(
  product: Pick<DemoCatalogProduct, "name" | "category" | "sourceCategory">,
): boolean {
  if (product.category !== "fashion") return false;
  if (APPAREL_SOURCE_CATEGORIES.has(product.sourceCategory)) return true;
  if (NON_APPAREL_NAME_PATTERN.test(product.name)) return false;
  return APPAREL_NAME_PATTERN.test(product.name);
}

/**
 * Deterministic per-size stock for simulated apparel variants. Stock is always
 * a plausible positive number when the parent listing is in stock.
 */
export function simulatedSizeStock(
  product: Pick<DemoCatalogProduct, "source" | "sourceId">,
  size: ApparelSize,
  parentStock: number,
): number {
  if (parentStock <= 0) return 0;
  const cap = Math.max(4, Math.min(24, parentStock));
  return 4 + (fnv1a(`${product.source}:${product.sourceId}:size:${size}`) % cap);
}

export function demoImageId(productId: string): string {
  return `${productId}i1`;
}

export function demoImageAlt(product: Pick<DemoCatalogProduct, "brand" | "name">): string {
  return `${product.brand} ${product.name}`;
}

/** "₹1,299" style base price converted to paise-ending-99 whole rupees. */
function toPsychologicalRupees(raw: number, min: number): number {
  const rounded = Math.max(min, Math.round(raw / 10) * 10 - 1);
  return Math.max(9, rounded);
}

/**
 * Simulates commercial fields for one dataset product. Pure and deterministic:
 * the same product always yields the same price, rating, stock and badges.
 */
export function simulateListing(
  product: Pick<DemoCatalogProduct, "source" | "sourceId" | "category">,
  sourceCategory?: string,
): SimulatedListing {
  const rng = mulberry32(fnv1a(`${product.source}:${product.sourceId}`));
  const band = CATEGORY_PRICE_BANDS[product.category] ?? [199, 9999];
  const [min, max] = band;

  // Skew toward the affordable end of each band so storefront rows feel real.
  const pricePosition = Math.pow(rng(), 2.1);
  const priceRupees = toPsychologicalRupees(min + (max - min) * pricePosition, min);
  const priceMinor = priceRupees * 100;

  const hasDiscount = rng() < 0.46;
  let compareAtPriceMinor: number | null = null;
  let discountPercent: number | null = null;
  if (hasDiscount) {
    const chosen = DISCOUNT_PERCENTAGES[Math.floor(rng() * DISCOUNT_PERCENTAGES.length)]!;
    const rawCompare = Math.ceil(priceRupees / (1 - chosen / 100) / 10) * 10 - 1;
    if (rawCompare > priceRupees) {
      compareAtPriceMinor = rawCompare * 100;
      discountPercent = Math.round(((rawCompare - priceRupees) / rawCompare) * 100);
    }
  }

  const reviewCount = 6 + Math.floor(Math.pow(rng(), 2.2) * 4600);
  const rating = Math.min(
    4.9,
    Math.max(3.5, Math.round((3.7 + rng() * 1.2 + (reviewCount > 1500 ? 0.1 : 0)) * 10) / 10),
  );

  const stockRoll = rng();
  const stock =
    stockRoll < 0.035 ? 0 : stockRoll < 0.16 ? 3 + Math.floor(rng() * 7) : 12 + Math.floor(rng() * 180);

  const daysAgo = Math.floor(rng() * 150);
  const createdAt = new Date(SIMULATION_EPOCH_MS - daysAgo * 86_400_000);

  const tags: string[] = [];
  if (discountPercent !== null && discountPercent >= 20) tags.push("deal");
  if (reviewCount >= 1800 && rating >= 4.3) tags.push("bestseller");
  if (rating >= 4.6 && reviewCount >= 500) tags.push("featured");
  if (daysAgo <= 21) tags.push("new");

  const weightBase =
    product.category === "furniture"
      ? 6000
      : product.category === "grocery" || product.category === "beauty-personal-care"
        ? 180
        : 350;
  const weightGrams = weightBase + Math.floor(rng() * (weightBase === 6000 ? 9000 : 1800));

  return {
    priceMinor,
    compareAtPriceMinor,
    discountPercent,
    rating: rating.toFixed(2),
    reviewCount,
    stock,
    weightGrams,
    tags: tags.slice(0, 3),
    createdAt,
  };
  // Note: sourceCategory is accepted for future category-specific tweaks while
  // keeping the simulation contract stable.
  void sourceCategory;
}

export function listingSourceLabel(source: DemoCatalogSource): string {
  return source === "abo"
    ? "Amazon Berkeley Objects (ABO) dataset"
    : "DummyJSON products dataset";
}

/** Validates structural integrity of the committed dataset file. */
export function validateDemoCatalog(dataset: DemoCatalogFile): string[] {
  const errors: string[] = [];
  if (dataset.schemaVersion !== 1) errors.push("unsupported schemaVersion");
  const categorySlugs = new Set<string>();
  for (const category of dataset.categories) {
    if (categorySlugs.has(category.slug)) errors.push(`duplicate category ${category.slug}`);
    categorySlugs.add(category.slug);
  }
  const productIds = new Set<string>();
  const slugs = new Set<string>();
  const sourceIds = new Set<string>();
  for (const product of dataset.products) {
    if (productIds.has(product.id)) errors.push(`duplicate product id ${product.id}`);
    productIds.add(product.id);
    if (slugs.has(product.slug)) errors.push(`duplicate slug ${product.slug}`);
    slugs.add(product.slug);
    const sourceKey = `${product.source}:${product.sourceId}`;
    if (sourceIds.has(sourceKey)) errors.push(`duplicate source id ${sourceKey}`);
    sourceIds.add(sourceKey);
    if (!categorySlugs.has(product.category)) {
      errors.push(`product ${product.id} has unknown category ${product.category}`);
    }
    if (!/^https:\/\//.test(product.imageUrl)) {
      errors.push(`product ${product.id} has non-https image URL`);
    }
    if (!product.name.trim() || !product.brand.trim() || !product.description.trim()) {
      errors.push(`product ${product.id} is missing required text`);
    }
  }
  return errors;
}
