import { z } from "zod";

/**
 * ShopGrade catalog: 2,000 authentic dataset-backed products across 13
 * top-level aisles, with a Men/Women/Boys/Girls fashion subtree.
 *
 * Real product names, brands, descriptions and image URLs come from documented
 * public datasets (see data/catalog/README.md). Commercial fields (price,
 * discount, rating, review count, stock, badges, weights) are simulated
 * deterministically from `source:sourceId` so re-imports are reproducible.
 */

export type CatalogSource = "abo" | "dummyjson";

export const FASHION_BRANCHES = ["men", "women", "boys", "girls"] as const;
export type FashionBranch = (typeof FASHION_BRANCHES)[number];

export const FASHION_SUBCATEGORIES = [
  "tops",
  "bottoms",
  "dresses",
  "outerwear",
  "footwear",
  "accessories",
] as const;
export type FashionSubcategory = (typeof FASHION_SUBCATEGORIES)[number];

/** Dresses are only part of the Women and Girls branches. */
export function subcategoriesForBranch(branch: FashionBranch): readonly FashionSubcategory[] {
  return branch === "men" || branch === "boys"
    ? FASHION_SUBCATEGORIES.filter((subcategory) => subcategory !== "dresses")
    : FASHION_SUBCATEGORIES;
}

export function fashionCategorySlugsForBranch(branch: FashionBranch): string[] {
  return [branch, ...subcategoriesForBranch(branch).map((sub) => `${branch}-${sub}`)];
}

export const ALL_FASHION_CATEGORY_SLUGS: readonly string[] = [
  "fashion",
  ...FASHION_BRANCHES.flatMap((branch) => fashionCategorySlugsForBranch(branch)),
];

export function allCatalogCategorySlugs(roots: readonly string[] = ROOT_CATEGORY_SLUGS): string[] {
  return [...new Set([...roots, ...ALL_FASHION_CATEGORY_SLUGS])];
}

export function isFashionBranch(value: string): value is FashionBranch {
  return (FASHION_BRANCHES as readonly string[]).includes(value);
}

export const ROOT_CATEGORY_SLUGS = [
  "electronics",
  "fashion",
  "furniture",
  "home-decor",
  "home-kitchen",
  "grocery",
  "beauty-personal-care",
  "health-wellness",
  "sports-fitness",
  "pet-supplies",
  "books-stationery",
  "automotive",
  "tools-hardware",
] as const;

export interface CatalogCategory {
  slug: string;
  name: string;
  description: string;
  parent: string | null;
}

export interface CatalogPriceEstimate {
  referenceId: string;
  amountMinor: number;
  basis: "comparable_market_sample";
}

export interface CatalogPriceReference {
  id: string;
  category: string;
  urls: string[];
  samples: { label: string; priceMinor: number }[];
}

export interface CatalogMarketPricing {
  retrievedOn: string;
  basis: "comparable_market_sample";
  references: CatalogPriceReference[];
}

export interface CatalogProduct {
  source: CatalogSource;
  sourceId: string;
  name: string;
  brand: string;
  /** Top-level aisle slug (kept for compatibility with the original dataset). */
  category: string;
  sourceCategory: string;
  bullets: string[];
  color: string | null;
  imageUrl: string;
  sourceUrl: string;
  slug: string;
  id: string;
  description: string;
  /** Full category path, e.g. `fashion/women/dresses` or `electronics`. */
  categoryPath: string;
  /** Descriptive search tags generated at build time. */
  tags: string[];
  priceEstimate?: CatalogPriceEstimate;
}

export interface RetiredCatalogProduct {
  product: CatalogProduct;
  reason: "no_distinct_source_listed_media";
  replacementProductId: string;
}

export interface CatalogFile {
  schemaVersion: number;
  generatedAt: string;
  attribution: Record<string, unknown>;
  categories: CatalogCategory[];
  products: CatalogProduct[];
  retiredProducts?: RetiredCatalogProduct[];
  marketPricing?: CatalogMarketPricing;
}

/** @deprecated use CatalogFile */
export type DemoCatalogFile = CatalogFile;
/** @deprecated use CatalogCategory */
export type DemoCatalogCategory = CatalogCategory;
/** @deprecated use CatalogProduct */
export type DemoCatalogProduct = CatalogProduct;
/** @deprecated use CatalogSource */
export type DemoCatalogSource = CatalogSource;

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

/** Simulated INR price bands (in whole rupees) per top-level category slug. */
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
const APPAREL_NAME_PATTERN =
  /\b(t-?shirts?|polo\s+shirts?|shirts?|tee|hoodies?|sweatshirts?|jeans?|trousers?|shorts|jackets?|sweaters?|cardigans?|dresses)\b/i;
const NON_APPAREL_NAME_PATTERN =
  /\b(shoes?|sandals?|heels?|pumps?|sneakers?|trainers?|loafers?|boots?|bags?|wallets?|watches?|glasses|sunglasses|jewel(?:le)?ry|earrings?|necklaces?|pendants?|rings?|wall\s+art|skirt\s+length|bed\s+skirt|cold\s+weather|leotards?|hats?|gloves?|mittens?|scar(?:f|ves)|accessories)\b/i;

/** Apparel products get simulated size variants so shoppers can pick S/M/L/XL. */
export function isApparelProduct(
  product: Pick<CatalogProduct, "name" | "category" | "sourceCategory">,
): boolean {
  if (product.category !== "fashion") return false;
  if (APPAREL_SOURCE_CATEGORIES.has(product.sourceCategory)) return true;
  if (NON_APPAREL_NAME_PATTERN.test(product.name)) return false;
  return APPAREL_NAME_PATTERN.test(product.name);
}

/** Deterministic per-size stock for simulated apparel variants. */
export function simulatedSizeStock(
  product: Pick<CatalogProduct, "source" | "sourceId">,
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

export function demoImageAlt(product: Pick<CatalogProduct, "brand" | "name">): string {
  return `${product.brand} ${product.name}`;
}

/** "₹1,299" style base price converted to paise-ending-99 whole rupees. */
function toPsychologicalRupees(raw: number, min: number): number {
  const rounded = Math.max(min, Math.round(raw / 10) * 10 - 1);
  return Math.max(9, rounded);
}

/** Simulates commercial fields for one product, deterministically. */
export function simulateListing(
  product: Pick<CatalogProduct, "source" | "sourceId" | "category" | "priceEstimate">,
  sourceCategory?: string,
): SimulatedListing {
  const rng = mulberry32(fnv1a(`${product.source}:${product.sourceId}`));
  const band = CATEGORY_PRICE_BANDS[product.category] ?? [199, 9999];
  const [min, max] = band;

  const pricePosition = Math.pow(rng(), 2.1);
  const priceRupees = toPsychologicalRupees(min + (max - min) * pricePosition, min);
  const priceMinor = product.priceEstimate?.amountMinor ?? priceRupees * 100;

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

  if (product.priceEstimate) {
    compareAtPriceMinor = null;
    discountPercent = null;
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
  void sourceCategory;
}

export function listingSourceLabel(source: CatalogSource): string {
  return source === "abo"
    ? "Amazon Berkeley Objects (ABO) dataset"
    : "DummyJSON products dataset";
}

const categorySchema = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  parent: z.string().min(1).nullable(),
});

const productSchema = z.object({
  source: z.enum(["abo", "dummyjson"]),
  sourceId: z.string().min(1),
  name: z.string().min(2),
  brand: z.string().min(1),
  category: z.string().min(1),
  sourceCategory: z.string(),
  bullets: z.array(z.string()),
  color: z.string().nullable(),
  imageUrl: z.string().url(),
  sourceUrl: z.string().url(),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120),
  id: z.string().regex(/^sgc[0-9a-f]{12}$/),
  description: z.string().min(10),
  categoryPath: z.string().min(1),
  tags: z.array(z.string().min(1)).min(1),
  priceEstimate: z.object({
    referenceId: z.string().min(1),
    amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    basis: z.literal("comparable_market_sample"),
  }).optional(),
});

const catalogSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string().min(1),
  attribution: z.record(z.unknown()),
  categories: z.array(categorySchema).min(ROOT_CATEGORY_SLUGS.length),
  products: z.array(productSchema),
  marketPricing: z.object({
    retrievedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    basis: z.literal("comparable_market_sample"),
    references: z.array(z.object({
      id: z.string().min(1),
      category: z.string().min(1),
      urls: z.array(z.string().url().startsWith("https://")).min(1),
      samples: z.array(z.object({ label: z.string().min(1), priceMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) })).min(1),
    })).min(1),
  }).optional(),
  retiredProducts: z.array(z.object({
    product: productSchema,
    reason: z.literal("no_distinct_source_listed_media"),
    replacementProductId: z.string().regex(/^sgc[0-9a-f]{12}$/),
  })).optional(),
});

export function isCatalogSourceImageUrl(product: Pick<CatalogProduct, "source" | "imageUrl">): boolean {
  try {
    const raw = product.imageUrl.match(/^https:\/\/([^/?#]+)(\/[^?#]*)$/);
    if (!raw || /[^\x21-\x7E]/.test(product.imageUrl) || product.imageUrl.includes("\\")) return false;
    const url = new URL(product.imageUrl);
    if (url.protocol !== "https:" || raw[1] !== url.hostname || url.username || url.password || url.port || url.search || url.hash) return false;
    const mediaPath = decodeURIComponent(raw[2]!);
    if (mediaPath.includes("\\") || mediaPath.split("/").some((part) => part === "." || part === "..")) return false;
    if (product.source === "dummyjson") return url.hostname === "cdn.dummyjson.com" && /^\/product-images\/[^/]+\/[^/]+\/(?:[1-9][0-9]*|thumbnail)\.webp$/.test(mediaPath);
    if (url.hostname === "m.media-amazon.com") return /^\/images\/I\/[A-Za-z0-9_+\-]+(?:\._[A-Za-z0-9_,]+)?\.(?:jpe?g|png|webp)$/i.test(mediaPath);
    return url.hostname === "amazon-berkeley-objects.s3.amazonaws.com" && /^\/images\/(?:original|small)\/[0-9a-f]{2}\/[0-9a-f]{8}\.jpg$/.test(mediaPath);
  } catch {
    return false;
  }
}

export function canonicalCatalogImageKey(value: string): string {
  const url = new URL(value);
  const path = decodeURIComponent(url.pathname);
  if (url.hostname === "m.media-amazon.com") {
    const match = path.match(/^\/images\/I\/([^/]+?)(?:\._[^/]+)?\.(?:jpe?g|png|webp)$/i);
    if (match) return `${url.hostname}:${match[1]}`;
  }
  if (url.hostname === "amazon-berkeley-objects.s3.amazonaws.com") {
    const match = path.match(/^\/images\/(?:original|small)\/([0-9a-f]{2}\/[0-9a-f]{8}\.jpg)$/);
    if (match) return `${url.hostname}:${match[1]}`;
  }
  return `${url.hostname}${path}`;
}

/** Validates structural integrity of the committed dataset file. */
export function validateDemoCatalog(input: unknown): string[] {
  const parsed = catalogSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  }
  const dataset = parsed.data;
  const errors: string[] = [];

  if (dataset.products.length !== 2000) {
    errors.push(`catalog must contain exactly 2000 products (found ${dataset.products.length})`);
  }

  const bySlug = new Map<string, CatalogCategory>();
  for (const category of dataset.categories) {
    if (bySlug.has(category.slug)) errors.push(`duplicate category ${category.slug}`);
    bySlug.set(category.slug, category);
  }
  for (const root of ROOT_CATEGORY_SLUGS) {
    const category = bySlug.get(root);
    if (!category) errors.push(`missing root category ${root}`);
    else if (category.parent !== null) errors.push(`root category ${root} must have no parent`);
  }
  for (const branch of FASHION_BRANCHES) {
    const category = bySlug.get(branch);
    if (!category) errors.push(`missing fashion branch ${branch}`);
    else if (category.parent !== "fashion") errors.push(`branch ${branch} must have parent fashion`);
    for (const sub of subcategoriesForBranch(branch)) {
      const leaf = bySlug.get(`${branch}-${sub}`);
      if (!leaf) errors.push(`missing fashion category ${branch}-${sub}`);
      else if (leaf.parent !== branch) errors.push(`fashion category ${branch}-${sub} must have parent ${branch}`);
    }
  }
  for (const category of dataset.categories) {
    if (category.parent && !bySlug.has(category.parent)) {
      errors.push(`category ${category.slug} has unknown parent ${category.parent}`);
    }
  }

  const ids = new Set<string>();
  const slugs = new Set<string>();
  const sourceKeys = new Set<string>();
  const imageKeys = new Set<string>();
  const priceRefs = new Map<string, CatalogPriceReference>();
  for (const ref of dataset.marketPricing?.references ?? []) {
    if (priceRefs.has(ref.id)) errors.push(`duplicate market price reference ${ref.id}`);
    priceRefs.set(ref.id, ref);
  }
  for (const product of dataset.products) {
    if (ids.has(product.id)) errors.push(`duplicate product id ${product.id}`);
    ids.add(product.id);
    if (slugs.has(product.slug)) errors.push(`duplicate slug ${product.slug}`);
    slugs.add(product.slug);
    const sourceKey = `${product.source}:${product.sourceId}`;
    if (sourceKeys.has(sourceKey)) errors.push(`duplicate source id ${sourceKey}`);
    sourceKeys.add(sourceKey);

    if (!ROOT_CATEGORY_SLUGS.includes(product.category as (typeof ROOT_CATEGORY_SLUGS)[number])) {
      errors.push(`product ${product.id} references unknown category ${product.category}`);
    }
    if (!isCatalogSourceImageUrl(product)) {
      errors.push(`product ${product.id} has unsupported source image URL`);
    }
    try {
      const key = canonicalCatalogImageKey(product.imageUrl);
      if (imageKeys.has(key)) errors.push(`duplicate catalog image ${product.id}`);
      imageKeys.add(key);
    } catch {
      errors.push(`product ${product.id} has malformed image URL`);
    }
    if (product.priceEstimate) {
      const ref = priceRefs.get(product.priceEstimate.referenceId);
      const prices = ref?.samples.map((sample) => sample.priceMinor) ?? [];
      if (!ref || ref.category !== product.category || !prices.includes(product.priceEstimate.amountMinor)) {
        errors.push(`product ${product.id} has unsupported market price estimate`);
      }
    }
    if (!product.name.trim() || !product.brand.trim() || !product.description.trim()) {
      errors.push(`product ${product.id} is missing required text`);
    }

    if (product.category === "fashion") {
      const parts = product.categoryPath.split("/");
      const branchRaw = parts[1] ?? "";
      if (parts.length !== 3 || parts[0] !== "fashion" || !isFashionBranch(branchRaw)) {
        errors.push(`product ${product.id} has invalid fashion categoryPath ${product.categoryPath}`);
      } else {
        const branch = branchRaw;
        const leaf = parts[2]!;
        const allowed = subcategoriesForBranch(branch) as readonly string[];
        if (!allowed.includes(leaf)) {
          errors.push(`product ${product.id} has invalid fashion categoryPath ${product.categoryPath}`);
        } else if (!bySlug.has(`${branch}-${leaf}`)) {
          errors.push(`product ${product.id} references missing category ${branch}-${leaf}`);
        }
      }
    } else if (product.categoryPath !== product.category) {
      errors.push(`product ${product.id} categoryPath must match category ${product.category}`);
    }
  }
  const retiredIds = new Set<string>();
  const retiredSourceKeys = new Set<string>();
  const replacements = new Set<string>();
  const activeById = new Map(dataset.products.map((product) => [product.id, product]));
  for (const retired of dataset.retiredProducts ?? []) {
    const old = retired.product;
    const key = `${old.source}:${old.sourceId}`;
    if (ids.has(old.id) || sourceKeys.has(key) || retiredIds.has(old.id) || retiredSourceKeys.has(key)) {
      errors.push(`retired catalog identity overlaps active or retired listing ${old.id}`);
    }
    retiredIds.add(old.id);
    retiredSourceKeys.add(key);
    const replacement = activeById.get(retired.replacementProductId);
    if (replacements.has(retired.replacementProductId) || !replacement || replacement.categoryPath !== old.categoryPath || replacement.sourceCategory !== old.sourceCategory) {
      errors.push(`retired product ${old.id} has invalid replacement`);
    }
    replacements.add(retired.replacementProductId);
  }
  return errors;
}

export function categorySlugForProduct(product: Pick<CatalogProduct, "category" | "categoryPath">): string {
  if (product.category !== "fashion") return product.category;
  const leaf = product.categoryPath.split("/").pop();
  return leaf ? `${product.categoryPath.split("/")[1]}-${leaf}` : product.category;
}

export function rootCategoryForProduct(product: Pick<CatalogProduct, "categoryPath">): string {
  return product.categoryPath.split("/")[0] ?? product.categoryPath;
}
