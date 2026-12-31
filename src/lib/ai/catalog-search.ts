import type { CatalogSource, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isPurchasableSource } from "@/lib/catalog/source";
import { decimalToMinor } from "@/lib/money";
import {
  CATEGORY_BROWSE_TERMS,
  type ParsedAssistantQuery,
} from "@/lib/ai/query-parser";
import type { AssistantProduct, AssistantProductVariant } from "@/lib/ai/types";

export interface DecimalLike {
  toString(): string;
}

export interface CatalogVariantRow {
  id: string;
  sku?: string | null;
  name: string;
  attributes?: unknown;
  price: DecimalLike | number | string;
  compareAtPrice?: DecimalLike | number | string | null;
  stock: number;
  reserved?: number;
  isActive?: boolean;
}

export interface CatalogProductRow {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  brand: string;
  basePrice: DecimalLike | number | string;
  currency?: string | null;
  rating: DecimalLike | number | string;
  reviewCount: number;
  catalogSource: string;
  tags?: string[];
  category: { name: string; slug: string };
  images?: { url: string; alt?: string | null }[];
  variants: CatalogVariantRow[];
}

export interface CatalogSearchOptions {
  maxResults?: number;
  take?: number;
}

export interface CatalogSearchRelaxed {
  size?: boolean;
  budget?: boolean;
  gender?: boolean;
  brand?: boolean;
}

export interface CatalogSearchResult {
  products: AssistantProduct[];
  totalMatches: number;
  relaxed: CatalogSearchRelaxed;
}

const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL"];

const GENDER_PATTERNS: Record<"men" | "women", RegExp> = {
  men: /\b(men|men's|mens|man|male|boys?)\b/i,
  women: /\b(women|women's|womens|woman|ladies|female|girls?)\b/i,
};

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
      result[key] = String(raw);
    }
  }
  return result;
}

function toNumber(value: DecimalLike | number | string): number {
  const numeric = typeof value === "number" ? value : Number(value.toString());
  return Number.isFinite(numeric) ? numeric : 0;
}

function toMinor(value: DecimalLike | number | string): number {
  return decimalToMinor(typeof value === "number" ? value : value.toString());
}

function variantSize(attributes: Record<string, string>, name: string): string | undefined {
  const raw = attributes.Size ?? attributes.size ?? attributes.SIZE;
  if (raw) return raw.trim().toUpperCase();
  const upper = name.trim().toUpperCase();
  return SIZE_ORDER.includes(upper) || upper === "XS" || upper === "XXL" ? upper : undefined;
}

function sizeRank(size: string | undefined): number {
  if (!size) return SIZE_ORDER.length + 1;
  const index = SIZE_ORDER.indexOf(size);
  return index === -1 ? SIZE_ORDER.length : index;
}

function mapVariants(row: CatalogProductRow): AssistantProductVariant[] {
  return (row.variants ?? [])
    .filter((variant) => variant.isActive !== false)
    .map((variant) => {
      const attributes = asStringRecord(variant.attributes);
      const size = variantSize(attributes, variant.name);
      const priceMinor = toMinor(variant.price);
      const rawCompare =
        variant.compareAtPrice !== null && variant.compareAtPrice !== undefined
          ? toMinor(variant.compareAtPrice)
          : null;
      const available = Math.max(0, variant.stock - (variant.reserved ?? 0));
      return {
        id: variant.id,
        name: size ?? (variant.name || "Default"),
        sku: variant.sku ?? variant.id,
        attributes,
        priceMinor,
        compareAtPriceMinor: rawCompare !== null && rawCompare > priceMinor ? rawCompare : null,
        available,
        inStock: available > 0,
        ...(size ? { size } : {}),
      } as AssistantProductVariant & { size?: string };
    });
}

function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
}

function textTermsFor(parsed: ParsedAssistantQuery): string[] {
  const query = parsed.searchQuery.trim().toLowerCase();
  if (!query) return [];
  if (!parsed.productType && CATEGORY_BROWSE_TERMS.has(query)) return [];
  return tokenizeQuery(query);
}

function matchesGender(haystack: string, gender: "men" | "women"): boolean {
  return GENDER_PATTERNS[gender].test(haystack);
}

function computeRelevance(
  parsed: ParsedAssistantQuery,
  terms: string[],
  fields: { name: string; brand: string; description: string; tags: string },
): number {
  if (terms.length === 0) return 0;
  let relevance = 0;
  let matchedTerms = 0;
  for (const term of terms) {
    let termScore = 0;
    if (fields.name.includes(term)) termScore += 7;
    if (fields.brand.includes(term)) termScore += 2;
    if (fields.description.includes(term)) termScore += 1;
    if (fields.tags.includes(term)) termScore += 1;
    if (termScore > 0) {
      matchedTerms += 1;
      relevance += termScore;
    }
  }
  if (matchedTerms === 0) return 0;
  if (terms.length > 1 && matchedTerms === terms.length) relevance += 8;
  if (parsed.productType === "t-shirt") {
    if (/\bt[-\s]?shirts?\b|\btshirts?\b|\btees?\b/i.test(fields.name)) {
      relevance += 18;
    }
  } else if (parsed.productType) {
    const type = parsed.productType.toLowerCase();
    if (fields.name.includes(type)) relevance += 12;
    else if (type === "shirt" && /\bshirts?\b/i.test(fields.name)) relevance += 10;
  }
  return relevance;
}

function isExactProductType(parsed: ParsedAssistantQuery, nameLower: string): boolean {
  if (parsed.productType === "t-shirt") {
    return /\bt[-\s]?shirts?\b|\btshirts?\b|\btees?\b/i.test(nameLower);
  }
  if (parsed.productType) return nameLower.includes(parsed.productType.toLowerCase());
  return false;
}

export interface EvaluatedProduct {
  product: AssistantProduct;
  relevance: number;
  qualityScore: number;
  discountPercent: number;
  isExactType: boolean;
}

function evaluateRow(
  row: CatalogProductRow,
  parsed: ParsedAssistantQuery,
  terms: string[],
): EvaluatedProduct | null {
  if (parsed.categorySlug && row.category.slug !== parsed.categorySlug) return null;
  if (parsed.brand) {
    const brandLower = row.brand.toLowerCase();
    const nameLower = row.name.toLowerCase();
    const wanted = parsed.brand.toLowerCase();
    if (!brandLower.includes(wanted) && !nameLower.includes(wanted)) return null;
  }
  if (!isPurchasableSource(row.catalogSource as CatalogSource)) return null;

  const nameLower = row.name.toLowerCase();
  const brandLower = row.brand.toLowerCase();
  const descriptionLower = (row.description ?? "").toLowerCase();
  const tagsLower = (row.tags ?? []).join(" ").toLowerCase();

  // A specific product type (for example "t-shirt") must be matched exactly.
  // If the catalog has no such item in budget, the relaxation loop can drop
  // the budget instead of quietly substituting a different garment.
  const exactType = isExactProductType(parsed, nameLower);
  if (parsed.productType && !exactType) return null;

  if (parsed.gender && !matchesGender(`${nameLower} ${descriptionLower}`, parsed.gender)) {
    return null;
  }
  if (parsed.color) {
    const color = parsed.color.toLowerCase();
    if (!`${nameLower} ${descriptionLower} ${tagsLower}`.includes(color)) return null;
  }

  const relevance = computeRelevance(parsed, terms, {
    name: nameLower,
    brand: brandLower,
    description: descriptionLower,
    tags: tagsLower,
  });
  if (terms.length > 0 && relevance === 0) return null;

  const mapped = mapVariants(row);
  const inStock = mapped.filter((variant) => variant.inStock);

  // A size request must be satisfied by an active in-stock variant of that size.
  let pool: AssistantProductVariant[] = inStock;
  if (parsed.size) {
    pool = inStock.filter(
      (variant) => (variant as AssistantProductVariant & { size?: string }).size === parsed.size,
    );
    if (pool.length === 0) return null;
  }
  if (pool.length === 0) return null;

  const sortedPool = [...pool].sort((a, b) => {
    if (a.priceMinor !== b.priceMinor) return a.priceMinor - b.priceMinor;
    const sizeA = (a as AssistantProductVariant & { size?: string }).size;
    const sizeB = (b as AssistantProductVariant & { size?: string }).size;
    return sizeRank(sizeA) - sizeRank(sizeB);
  });
  const selected = sortedPool[0]!;
  const priceMinor = selected.priceMinor;

  if (parsed.minPriceMinor !== undefined && priceMinor < parsed.minPriceMinor) return null;
  if (parsed.maxPriceMinor !== undefined && priceMinor > parsed.maxPriceMinor) return null;

  const rating = Math.max(0, Math.min(5, toNumber(row.rating)));
  const reviewCount = Math.max(0, row.reviewCount);
  // Bayesian-style weighted rating so a single 5-star review does not beat a
  // product with hundreds of strong reviews.
  const qualityScore = (rating * reviewCount + 4.0 * 40) / (reviewCount + 40);
  const compareAt = selected.compareAtPriceMinor;
  const discountPercent =
    compareAt && compareAt > priceMinor
      ? Math.round(((compareAt - priceMinor) / compareAt) * 100)
      : 0;

  const availableSizes = [
    ...new Set(
      inStock
        .map((variant) => (variant as AssistantProductVariant & { size?: string }).size)
        .filter((size): size is string => Boolean(size)),
    ),
  ].sort((a, b) => sizeRank(a) - sizeRank(b));

  // Total available across the variants the shopper can actually pick.
  const available = inStock.reduce((sum, variant) => sum + variant.available, 0);

  const selectedSize = (selected as AssistantProductVariant & { size?: string }).size;
  const reasons: string[] = [];
  if (exactType) reasons.push(parsed.productType === "t-shirt" ? "T-shirt match" : "Closest match");
  else if (relevance > 0) reasons.push("Matches your search");
  reasons.push(
    `Rated ${rating.toFixed(1)}/5 from ${reviewCount.toLocaleString("en-IN")} ${
      reviewCount === 1 ? "review" : "reviews"
    }`,
  );
  if (selectedSize && parsed.size && selectedSize === parsed.size) {
    reasons.push(`Size ${selectedSize} in stock`);
  } else if (discountPercent > 0) {
    reasons.push(`${discountPercent}% off`);
  } else if (availableSizes.length > 1) {
    reasons.push(`Sizes ${availableSizes.join(", ")} in stock`);
  }

  const image = row.images?.[0];
  const product: AssistantProduct = {
    id: row.id,
    name: row.name,
    slug: row.slug,
    brand: row.brand,
    categoryName: row.category.name,
    categorySlug: row.category.slug,
    priceMinor,
    compareAtPriceMinor: compareAt,
    currency: row.currency ?? "INR",
    rating,
    reviewCount,
    image: image?.url ?? null,
    imageAlt: image?.alt ?? row.name,
    catalogSource: row.catalogSource,
    purchasable: true,
    inStock: inStock.length > 0,
    available,
    variant: selected,
    availableSizes,
    reasons: reasons.slice(0, 4),
    href: `/products/${row.slug}`,
  };

  return { product, relevance, qualityScore, discountPercent, isExactType: exactType };
}

/**
 * Pure deterministic ranking over catalog rows. Exported separately so tests
 * and the LLM grounding layer can verify the ranking without a database.
 */
export function evaluateCatalogProducts(
  rows: CatalogProductRow[],
  parsed: ParsedAssistantQuery,
  options: CatalogSearchOptions = {},
): { products: AssistantProduct[]; totalMatches: number } {
  const terms = textTermsFor(parsed);
  const evaluated: EvaluatedProduct[] = [];
  for (const row of rows) {
    const item = evaluateRow(row, parsed, terms);
    if (item) evaluated.push(item);
  }

  evaluated.sort((a, b) => {
    if (parsed.wantsCheapest) {
      if (a.product.priceMinor !== b.product.priceMinor) {
        return a.product.priceMinor - b.product.priceMinor;
      }
      if (b.qualityScore !== a.qualityScore) return b.qualityScore - a.qualityScore;
      return b.product.reviewCount - a.product.reviewCount;
    }
    if (parsed.wantsBestRated) {
      if (b.qualityScore !== a.qualityScore) return b.qualityScore - a.qualityScore;
      if (b.product.rating !== a.product.rating) return b.product.rating - a.product.rating;
      if (b.product.reviewCount !== a.product.reviewCount) {
        return b.product.reviewCount - a.product.reviewCount;
      }
      return a.product.priceMinor - b.product.priceMinor;
    }
    if (parsed.wantsDeals) {
      if (b.discountPercent !== a.discountPercent) return b.discountPercent - a.discountPercent;
      if (b.qualityScore !== a.qualityScore) return b.qualityScore - a.qualityScore;
      return a.product.priceMinor - b.product.priceMinor;
    }
    if (b.relevance !== a.relevance) return b.relevance - a.relevance;
    if (b.isExactType !== a.isExactType) return b.isExactType ? 1 : -1;
    if (b.qualityScore !== a.qualityScore) return b.qualityScore - a.qualityScore;
    if (b.product.reviewCount !== a.product.reviewCount) {
      return b.product.reviewCount - a.product.reviewCount;
    }
    return a.product.priceMinor - b.product.priceMinor;
  });

  const maxResults = Math.max(1, Math.min(options.maxResults ?? 4, 8));
  const top = evaluated.slice(0, maxResults).map((item, index) => {
    const product = { ...item.product, reasons: [...item.product.reasons] };
    if (parsed.wantsCheapest && index === 0 && top_isUniquePrice(evaluated)) {
      product.reasons = ["Lowest price in these results", ...product.reasons].slice(0, 4);
    } else if (parsed.maxPriceMinor) {
      product.reasons = [
        ...product.reasons,
        `Under ₹${Math.round(parsed.maxPriceMinor / 100).toLocaleString("en-IN")}`,
      ].slice(0, 4);
    } else if (item.product.compareAtPriceMinor && item.discountPercent > 0) {
      const dealReason = `${item.discountPercent}% off`;
      if (!product.reasons.includes(dealReason)) {
        product.reasons = [...product.reasons, dealReason].slice(0, 4);
      }
    }
    return product;
  });

  return { products: top, totalMatches: evaluated.length };
}

function top_isUniquePrice(evaluated: EvaluatedProduct[]): boolean {
  if (evaluated.length < 2) return true;
  return evaluated[0]!.product.priceMinor < evaluated[1]!.product.priceMinor;
}

function buildWhere(parsed: ParsedAssistantQuery, searchQuery: string): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = { status: "ACTIVE" };
  if (parsed.categorySlug) where.category = { slug: parsed.categorySlug };
  if (parsed.minPriceMinor !== undefined || parsed.maxPriceMinor !== undefined) {
    where.basePrice = {
      ...(parsed.minPriceMinor !== undefined
        ? { gte: parsed.minPriceMinor / 100 }
        : {}),
      ...(parsed.maxPriceMinor !== undefined
        ? { lte: parsed.maxPriceMinor / 100 }
        : {}),
    };
  }
  const terms = tokenizeQuery(searchQuery);
  const isCategoryBrowse = !parsed.productType && CATEGORY_BROWSE_TERMS.has(searchQuery);
  if (terms.length > 0 && !isCategoryBrowse) {
    where.OR = terms.flatMap((term) => [
      { name: { contains: term, mode: "insensitive" as const } },
      { brand: { contains: term, mode: "insensitive" as const } },
      { description: { contains: term, mode: "insensitive" as const } },
      { tags: { has: term } },
    ]);
  }
  return where;
}

const candidateInclude = {
  category: { select: { name: true, slug: true } },
  images: {
    orderBy: { position: "asc" },
    take: 1,
    select: { url: true, alt: true },
  },
  variants: {
    where: { isActive: true },
    orderBy: { price: "asc" },
    select: {
      id: true,
      sku: true,
      name: true,
      attributes: true,
      price: true,
      compareAtPrice: true,
      stock: true,
      reserved: true,
    },
  },
} satisfies Prisma.ProductInclude;

async function fetchCandidates(
  parsed: ParsedAssistantQuery,
  searchQuery: string,
  take: number,
): Promise<CatalogProductRow[]> {
  const orderBy: Prisma.ProductOrderByWithRelationInput[] = parsed.wantsCheapest
    ? [{ basePrice: "asc" }]
    : [{ rating: "desc" }, { reviewCount: "desc" }];
  const rows = await db().product.findMany({
    where: buildWhere(parsed, searchQuery),
    orderBy,
    take,
    include: candidateInclude,
  });
  return rows as unknown as CatalogProductRow[];
}

function withoutQuery(
  parsed: ParsedAssistantQuery,
  overrides: Partial<ParsedAssistantQuery>,
): ParsedAssistantQuery {
  return { ...parsed, ...overrides };
}

/**
 * Grounded catalog retrieval for the assistant. Runs strictly first, then
 * progressively relaxes optional constraints (gender -> size -> budget -> brand)
 * so the assistant can explain what it relaxed instead of returning nothing.
 */
export async function searchCatalogForAssistant(
  parsed: ParsedAssistantQuery,
  options: CatalogSearchOptions = {},
): Promise<CatalogSearchResult> {
  const take = Math.max(20, Math.min(options.take ?? 120, 200));
  const relaxed: CatalogSearchRelaxed = {};

  const run = async (
    candidateQuery: string,
    effective: ParsedAssistantQuery,
  ): Promise<{ products: AssistantProduct[]; totalMatches: number }> => {
    const rows = await fetchCandidates(effective, candidateQuery, take);
    return evaluateCatalogProducts(rows, effective, options);
  };

  const queries = [parsed.searchQuery, ...parsed.fallbackQueries].filter(Boolean);

  const attempt = async (effective: ParsedAssistantQuery) => {
    for (const query of queries) {
      const result = await run(query, effective);
      if (result.products.length > 0) return result;
    }
    return run(parsed.searchQuery, effective);
  };

  const strict = await attempt(parsed);
  if (strict.products.length > 0) {
    return { products: strict.products, totalMatches: strict.totalMatches, relaxed };
  }

  // Diagnose which constraint is blocking the request by relaxing one
  // optional constraint at a time (budget first, then size, gender, brand)
  // so the reply can explain exactly what was relaxed.
  const singleRelaxations: Array<{
    flag: keyof CatalogSearchRelaxed;
    overrides: Partial<ParsedAssistantQuery>;
  }> = [
    { flag: "budget", overrides: { minPriceMinor: undefined, maxPriceMinor: undefined } },
    { flag: "size", overrides: { size: undefined } },
    { flag: "gender", overrides: { gender: undefined } },
    { flag: "brand", overrides: { brand: undefined } },
  ];
  const activeFlags: Array<keyof CatalogSearchRelaxed> = [];
  if (parsed.minPriceMinor !== undefined || parsed.maxPriceMinor !== undefined) {
    activeFlags.push("budget");
  }
  if (parsed.size) activeFlags.push("size");
  if (parsed.gender) activeFlags.push("gender");
  if (parsed.brand) activeFlags.push("brand");

  for (const relaxation of singleRelaxations) {
    if (!activeFlags.includes(relaxation.flag)) continue;
    const candidate = withoutQuery(parsed, relaxation.overrides);
    const result = await attempt(candidate);
    if (result.products.length > 0) {
      return {
        products: result.products,
        totalMatches: result.totalMatches,
        relaxed: { [relaxation.flag]: true },
      };
    }
  }

  // No single relaxation was enough: relax constraints cumulatively.
  let current = parsed;
  const cumulative: CatalogSearchRelaxed = {};
  for (const relaxation of singleRelaxations) {
    if (!activeFlags.includes(relaxation.flag)) continue;
    current = withoutQuery(current, relaxation.overrides);
    cumulative[relaxation.flag] = true;
    const result = await attempt(current);
    if (result.products.length > 0) {
      return { products: result.products, totalMatches: result.totalMatches, relaxed: cumulative };
    }
  }

  const finalResult = await attempt(current);
  return {
    products: finalResult.products,
    totalMatches: finalResult.totalMatches,
    relaxed: cumulative,
  };
}

/** Compact plain-text fact block handed to the optional LLM (never includes PII). */
export function productFactsForPrompt(products: AssistantProduct[]): string {
  return products
    .slice(0, 4)
    .map((product, index) => {
      const size = product.variant ? ` variant ${product.variant.name}` : "";
      const sizes = product.availableSizes.length ? ` sizes ${product.availableSizes.join("/")}` : "";
      return `${index + 1}. ${product.name} by ${product.brand} — ₹${Math.round(product.priceMinor / 100)} (${product.currency}), rating ${product.rating.toFixed(1)}/5 from ${product.reviewCount} reviews,${size}${sizes}, catalog source ${product.catalogSource}, link ${product.href}`;
    })
    .join("\n");
}
