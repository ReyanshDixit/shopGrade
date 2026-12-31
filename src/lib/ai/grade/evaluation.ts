import type { CatalogProduct } from "@/lib/catalog/catalog";
import { parseCatalogQuery } from "@/lib/search/fashion-query";

/**
 * Offline evaluation utilities for Grade's retrieval-augmented pipeline.
 *
 * They are deterministic and database-free so they can run in CI and in
 * `pnpm agent:eval` against the committed 2,000-product catalog. Production
 * retrieval (hybrid lexical + pgvector) is evaluated on the same query parser
 * and catalog taxonomy, so regressions in scope/token handling surface here.
 */

export interface RetrievalEvalCase {
  id: string;
  query: string;
  /** Optional required regex on the product name/brand/description. */
  expectedMatch?: RegExp;
  /** Optional explicit allowed category slugs; defaults to the query scope. */
  expectedCategorySlugs?: string[];
  maxPriceMinor?: number;
}

export interface RetrievalCaseResult {
  id: string;
  query: string;
  hit: boolean;
  /** 1-based rank of the first relevant result, or null when missed. */
  rank: number | null;
  /** Fraction of top-k results inside the requested category scope. */
  scopePrecision: number;
  topProducts: { id: string; name: string; categorySlug: string }[];
}

export interface RetrievalEvalReport {
  cases: number;
  k: number;
  hitRate: number;
  mrr: number;
  meanScopePrecision: number;
  passed: boolean;
  results: RetrievalCaseResult[];
}

/** Canonical product category slug: aisle for non-fashion, leaf for fashion. */
export function productCategorySlug(product: Pick<CatalogProduct, "category" | "categoryPath">): string {
  if (product.category === "fashion" && product.categoryPath) {
    const parts = product.categoryPath.split("/").filter(Boolean);
    if (parts.length >= 3) return `${parts[1]}-${parts[2]}`;
    if (parts.length === 2) return parts[1]!;
  }
  return product.category;
}

function inScope(
  product: Pick<CatalogProduct, "category" | "categoryPath">,
  categorySlugs: string[],
): boolean {
  if (categorySlugs.length === 0) return true;
  const leaf = productCategorySlug(product);
  const parts = product.categoryPath.split("/").filter(Boolean);
  return categorySlugs.some((slug) => {
    if (slug.startsWith("__no_products__")) return false;
    if (slug === product.category || slug === leaf) return true;
    if (parts.length >= 2 && slug === parts[1]) return true;
    return false;
  });
}

function lexicalScore(product: CatalogProduct, tokens: string[]): number {
  if (tokens.length === 0) return 1;
  const name = product.name.toLowerCase();
  const brand = product.brand.toLowerCase();
  const description = product.description.toLowerCase();
  const tags = product.tags.join(" ").toLowerCase();
  let score = 0;
  let matched = 0;
  for (const token of tokens) {
    const variants = [token, token.endsWith("s") ? token.slice(0, -1) : `${token}s`];
    let tokenScore = 0;
    if (variants.some((variant) => name.includes(variant))) tokenScore += 4;
    if (variants.some((variant) => brand.includes(variant))) tokenScore += 2;
    if (variants.some((variant) => tags.includes(variant))) tokenScore += 1;
    if (variants.some((variant) => description.includes(variant))) tokenScore += 0.5;
    if (tokenScore > 0) {
      matched += 1;
      score += tokenScore;
    }
  }
  if (matched === 0) return 0;
  if (matched === tokens.length) score += 2;
  return score / tokens.length;
}

export interface EvaluatedCatalogHit {
  product: CatalogProduct;
  categorySlug: string;
  score: number;
}

/**
 * Deterministic top-k retrieval over the committed catalog using the same
 * `parseCatalogQuery` intent parser as the live hybrid search.
 */
export function retrieveCatalogProducts(
  products: CatalogProduct[],
  query: string,
  options: { k?: number; maxPriceMinor?: number } = {},
): { hits: EvaluatedCatalogHit[]; categorySlugs: string[] } {
  const k = Math.max(1, Math.min(options.k ?? 4, 20));
  const intent = parseCatalogQuery(query);
  const tokens = intent.tokens;
  const scored: EvaluatedCatalogHit[] = [];
  for (const product of products) {
    if (!inScope(product, intent.categorySlugs)) continue;
    if (options.maxPriceMinor !== undefined) {
      // Products in the committed catalog do not carry simulated prices; tests
      // that need price filtering use the live DB path instead.
      void options.maxPriceMinor;
    }
    const score = lexicalScore(product, tokens);
    if (tokens.length > 0 && score <= 0) continue;
    scored.push({ product, categorySlug: productCategorySlug(product), score });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.product.name.localeCompare(b.product.name) ||
      a.product.id.localeCompare(b.product.id),
  );
  return { hits: scored.slice(0, k), categorySlugs: intent.categorySlugs };
}

export function evaluateCatalogRetrieval(
  products: CatalogProduct[],
  cases: RetrievalEvalCase[],
  options: { k?: number; hitRateThreshold?: number; mrrThreshold?: number } = {},
): RetrievalEvalReport {
  const k = options.k ?? 4;
  const results: RetrievalCaseResult[] = cases.map((testCase) => {
    const { hits, categorySlugs } = retrieveCatalogProducts(products, testCase.query, {
      k,
      maxPriceMinor: testCase.maxPriceMinor,
    });
    const expectedScope = testCase.expectedCategorySlugs ?? categorySlugs;
    const relevantIndex = hits.findIndex((hit) => {
      if (testCase.expectedCategorySlugs && !inScope(hit.product, testCase.expectedCategorySlugs)) {
        return false;
      }
      if (testCase.expectedMatch) {
        const haystack = `${hit.product.name} ${hit.product.brand} ${hit.product.description}`;
        if (!testCase.expectedMatch.test(haystack)) return false;
      }
      return true;
    });
    const inScopeCount = hits.filter((hit) => inScope(hit.product, expectedScope)).length;
    return {
      id: testCase.id,
      query: testCase.query,
      hit: relevantIndex >= 0 && hits.length > 0,
      rank: relevantIndex >= 0 ? relevantIndex + 1 : null,
      scopePrecision: hits.length > 0 ? inScopeCount / hits.length : 0,
      topProducts: hits.map((hit) => ({
        id: hit.product.id,
        name: hit.product.name,
        categorySlug: hit.categorySlug,
      })),
    };
  });

  const total = results.length || 1;
  const hitRate = results.filter((result) => result.hit).length / total;
  const mrr = results.reduce((sum, result) => sum + (result.rank ? 1 / result.rank : 0), 0) / total;
  const meanScopePrecision =
    results.reduce((sum, result) => sum + result.scopePrecision, 0) / total;
  const hitRateThreshold = options.hitRateThreshold ?? 0.95;
  const mrrThreshold = options.mrrThreshold ?? 0.85;
  return {
    cases: results.length,
    k,
    hitRate,
    mrr,
    meanScopePrecision,
    passed: hitRate >= hitRateThreshold && mrr >= mrrThreshold && meanScopePrecision >= 0.95,
    results,
  };
}

export interface GroundingEvaluation {
  grounded: boolean;
  inventedAmounts: string[];
  inventedOrderNumbers: string[];
}

const AMOUNT_PATTERN = /(?:₹|rs\.?\s*|inr\s*)(\d[\d,]*(?:\.\d+)?)/gi;
const ORDER_PATTERN = /\bSG-[A-Z0-9]{2,}-[A-Z0-9]{2,}\b/g;

function extractAmounts(text: string): string[] {
  return [...text.matchAll(AMOUNT_PATTERN)].map((match) => match[1]!.replace(/,/g, ""));
}

function extractOrderNumbers(text: string): string[] {
  return [...text.matchAll(ORDER_PATTERN)].map((match) => match[0]);
}

/**
 * Reply-level grounding check: every rupee amount and order number in the
 * final reply must exist in the retrieved/tool facts.
 */
export function evaluateGrounding(reply: string, facts: string): GroundingEvaluation {
  const allowedAmounts = new Set(extractAmounts(facts));
  const allowedOrders = new Set(extractOrderNumbers(facts));
  const inventedAmounts = [...new Set(extractAmounts(reply).filter((amount) => !allowedAmounts.has(amount)))];
  const inventedOrderNumbers = [
    ...new Set(extractOrderNumbers(reply).filter((order) => !allowedOrders.has(order))),
  ];
  return {
    grounded: inventedAmounts.length === 0 && inventedOrderNumbers.length === 0,
    inventedAmounts,
    inventedOrderNumbers,
  };
}

/** Curated regression suite spanning aisles, fashion hierarchy and attributes. */
export const DEFAULT_RETRIEVAL_EVAL_CASES: RetrievalEvalCase[] = [
  {
    id: "electronics-headphones",
    query: "headphones under 2000",
    expectedCategorySlugs: ["electronics"],
    expectedMatch: /headphone|earphone|earbud|headset/i,
  },
  {
    id: "grocery-coffee",
    query: "coffee",
    expectedCategorySlugs: ["grocery"],
    expectedMatch: /coffee/i,
  },
  {
    id: "fashion-girls-dresses",
    query: "girls dresses",
    expectedCategorySlugs: ["girls-dresses"],
    expectedMatch: /dress|frock/i,
  },
  {
    id: "fashion-boys-warm",
    query: "warm clothes for boys",
    expectedCategorySlugs: ["boys-outerwear"],
    expectedMatch: /fleece|sweater|jacket|cold|hat|scarf|mitten/i,
  },
  {
    id: "fashion-women-shoes",
    query: "women shoes",
    expectedCategorySlugs: ["women-footwear"],
    expectedMatch: /shoe|sneaker|boot|sandal|loafer|flat|heel|slipper/i,
  },
  {
    id: "furniture-sofa",
    query: "sofa",
    expectedCategorySlugs: ["furniture"],
    expectedMatch: /sofa|couch|loveseat|sectional/i,
  },
  {
    id: "home-decor-rug",
    query: "rug",
    expectedCategorySlugs: ["home-decor"],
    expectedMatch: /rug|carpet|dhurrie/i,
  },
  {
    id: "beauty-shampoo",
    query: "shampoo",
    expectedCategorySlugs: ["beauty-personal-care"],
    expectedMatch: /shampoo/i,
  },
  {
    id: "health-vitamins",
    query: "vitamins",
    expectedCategorySlugs: ["health-wellness"],
    expectedMatch: /vitamin|supplement|multivitamin/i,
  },
  {
    id: "pet-dog-food",
    query: "dog food",
    expectedCategorySlugs: ["pet-supplies"],
    expectedMatch: /dog/i,
  },
  {
    id: "sports-yoga",
    query: "yoga mat",
    expectedCategorySlugs: ["sports-fitness"],
    expectedMatch: /yoga/i,
  },
  {
    id: "automotive-oil",
    query: "motor oil",
    expectedCategorySlugs: ["automotive"],
    expectedMatch: /motor oil/i,
  },
  {
    id: "tools-screwdriver",
    query: "screwdriver",
    expectedCategorySlugs: ["tools-hardware"],
    expectedMatch: /screwdriver|driver|drill/i,
  },
  {
    id: "books-notebook",
    query: "notebook",
    expectedCategorySlugs: ["books-stationery"],
    expectedMatch: /notebook|journal|planner|paper/i,
  },
];
