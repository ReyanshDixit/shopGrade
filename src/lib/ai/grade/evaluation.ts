import { explicitProductNameConstraint, matchesProductNameConstraint } from "@/lib/search/product-intent";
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
  const nameConstraint = explicitProductNameConstraint(query);
  for (const product of products) {
    if (!inScope(product, intent.categorySlugs) || !matchesProductNameConstraint(product.name, nameConstraint)) continue;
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

/* -------------------------------------------------------------------------- */
/* Policy RAG, refund protocol and scope evaluation (offline, deterministic)  */
/* -------------------------------------------------------------------------- */

import { searchPolicies } from "@/lib/policies";
import {
  excerptForKnowledgeHit,
  loadApprovedKnowledgeChunks,
  retrieveKnowledge,
} from "@/lib/ai/grade/knowledge";
import {
  decideRefund,
  type RefundDecisionInput,
  type RefundOutcome,
  type RefundReason,
} from "@/lib/ai/grade/refund-decision";

export interface PolicyEvalCase {
  id: string;
  query: string;
  expectedSlug: string;
  /** A fact that must appear in the excerpt shown to the shopper. */
  oracle: RegExp;
}

/** Frozen policy golden set (25 cases across all 11 approved policies). */
export const POLICY_EVAL_CASES: PolicyEvalCase[] = [
  { id: "refund-timeline", query: "How long does a refund take?", expectedSlug: "refund", oracle: /5–7 business days/i },
  { id: "refund-timeline-after-inspection", query: "How long does a refund take after inspection?", expectedSlug: "refund", oracle: /5–7 business days/i },
  { id: "refund-not-available", query: "When is a refund not available?", expectedSlug: "refund", oracle: /outside the 7-day return window/i },
  { id: "refund-hinglish", query: "paisa wapas kab milega refund", expectedSlug: "refund", oracle: /5–7 business days/i },
  { id: "delivery-timeline", query: "How long does delivery take?", expectedSlug: "shipping", oracle: /business days/i },
  { id: "delivery-hinglish", query: "delivery kitne din me hoti hai", expectedSlug: "shipping", oracle: /business days/i },
  { id: "delivery-fee", query: "What is the delivery fee?", expectedSlug: "shipping", oracle: /₹79|₹999|free/i },
  { id: "return-window", query: "What is the return window?", expectedSlug: "returns", oracle: /7 calendar days/i },
  { id: "non-returnable", query: "Which items are not returnable?", expectedSlug: "returns", oracle: /not returnable/i },
  { id: "damaged-item", query: "How do I return a damaged item?", expectedSlug: "returns", oracle: /damaged|wrong|missing/i },
  { id: "pickup-fee", query: "What is the pickup fee for change of mind return?", expectedSlug: "returns", oracle: /₹99|pickup fee/i },
  { id: "exchange-size", query: "Can I exchange a size?", expectedSlug: "returns", oracle: /size exchange|7 days/i },
  { id: "cancel-after-dispatch", query: "Can I cancel my order after dispatch?", expectedSlug: "cancellation", oracle: /before dispatch/i },
  { id: "cancel-fee", query: "Is there a cancellation fee?", expectedSlug: "cancellation", oracle: /cancellation is free/i },
  { id: "upi", query: "Do you accept UPI payments?", expectedSlug: "payments", oracle: /UPI/i },
  { id: "cod", query: "Is cash on delivery available?", expectedSlug: "payments", oracle: /Cash on Delivery|cod/i },
  { id: "payment-methods", query: "What payment methods do you accept?", expectedSlug: "payments", oracle: /Card|UPI/i },
  { id: "password-reset", query: "How do I reset my password?", expectedSlug: "account", oracle: /password/i },
  { id: "delete-account", query: "How do I delete my account?", expectedSlug: "account", oracle: /delete/i },
  { id: "email-verification", query: "How long does email verification last?", expectedSlug: "account", oracle: /24 hours/i },
  { id: "cookies", query: "What cookies do you use?", expectedSlug: "cookies", oracle: /cookie/i },
  { id: "warranty", query: "What warranty do electronics have?", expectedSlug: "warranty", oracle: /6-month limited warranty/i },
  { id: "warranty-claim", query: "What is the warranty claim process?", expectedSlug: "warranty", oracle: /support@shopgrade\.example|2–3 business days/i },
  { id: "privacy-data", query: "What data do you collect?", expectedSlug: "privacy", oracle: /Account data|Order and delivery data/i },
  { id: "support-contact", query: "How do I contact support?", expectedSlug: "faq", oracle: /support|contact/i },
];

/** Questions with no supporting passage in the approved public corpus. */
export const POLICY_UNANSWERABLE_QUERIES: string[] = [
  "who won the 2026 cricket world cup",
  "zxqv plork wibble",
  "What is ShopGrade's policy on cryptocurrency mining?",
];

export interface PolicyCaseResult {
  id: string;
  query: string;
  expectedSlug: string;
  rank: number | null;
  topSlug: string | null;
  topHeading: string | null;
  topCitation: string | null;
  top1SlugHit: boolean;
  oracleHit: boolean;
}

export interface PolicyEvalReport {
  system: "baseline-lexical" | "candidate-knowledge-v1";
  cases: number;
  hitAt1: number;
  hitAt3: number;
  mrr: number;
  oracleAt1: number;
  /** Fraction of unanswerable queries that correctly returned no result. */
  abstentionRate: number;
  unanswerableAnswered: number;
  p95Ms: number;
  meanMs: number;
  results: PolicyCaseResult[];
}

function percentile95(samples: number[]): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1));
  return sorted[index]!;
}

function summarizePolicyReport(
  system: PolicyEvalReport["system"],
  results: PolicyCaseResult[],
  abstentionRate: number,
  unanswerableAnswered: number,
  latencies: number[],
): PolicyEvalReport {
  const total = Math.max(1, results.length);
  const hitAt1 = results.filter((result) => result.rank === 0).length / total;
  const hitAt3 = results.filter((result) => result.rank !== null && result.rank < 3).length / total;
  const mrr =
    results.reduce((sum, result) => sum + (result.rank !== null ? 1 / (result.rank + 1) : 0), 0) / total;
  const oracleAt1 = results.filter((result) => result.oracleHit).length / total;
  return {
    system,
    cases: results.length,
    hitAt1,
    hitAt3,
    mrr,
    oracleAt1,
    abstentionRate,
    unanswerableAnswered,
    p95Ms: percentile95(latencies),
    meanMs: latencies.reduce((sum, value) => sum + value, 0) / Math.max(1, latencies.length),
    results,
  };
}

/** Baseline: the original `searchPolicies` lexical retriever. */
export function evaluatePolicyBaseline(
  cases: readonly PolicyEvalCase[] = POLICY_EVAL_CASES,
  unanswerable: readonly string[] = POLICY_UNANSWERABLE_QUERIES,
): PolicyEvalReport {
  const latencies: number[] = [];
  const results: PolicyCaseResult[] = cases.map((testCase) => {
    const start = performance.now();
    const hits = searchPolicies(testCase.query, 3);
    latencies.push(performance.now() - start);
    const rank = hits.findIndex((hit) => hit.slug === testCase.expectedSlug);
    const top = hits[0];
    return {
      id: testCase.id,
      query: testCase.query,
      expectedSlug: testCase.expectedSlug,
      rank: rank >= 0 ? rank : null,
      topSlug: top?.slug ?? null,
      topHeading: top?.heading ?? null,
      topCitation: top?.href ?? null,
      top1SlugHit: rank === 0,
      oracleHit: Boolean(top && rank === 0 && testCase.oracle.test(top.excerpt)),
    };
  });
  let abstained = 0;
  for (const query of unanswerable) {
    const start = performance.now();
    const hits = searchPolicies(query, 3);
    latencies.push(performance.now() - start);
    if (hits.length === 0) abstained += 1;
  }
  return summarizePolicyReport(
    "baseline-lexical",
    results,
    unanswerable.length === 0 ? 1 : abstained / unanswerable.length,
    unanswerable.length - abstained,
    latencies,
  );
}

/** Candidate: versioned approved-only knowledge layer with abstention. */
export function evaluatePolicyCandidate(
  cases: readonly PolicyEvalCase[] = POLICY_EVAL_CASES,
  unanswerable: readonly string[] = POLICY_UNANSWERABLE_QUERIES,
): PolicyEvalReport {
  const chunks = loadApprovedKnowledgeChunks();
  const latencies: number[] = [];
  const results: PolicyCaseResult[] = cases.map((testCase) => {
    const start = performance.now();
    const result = retrieveKnowledge(chunks, testCase.query, { limit: 3 });
    latencies.push(performance.now() - start);
    const rank = result.hits.findIndex((hit) => hit.chunk.slug === testCase.expectedSlug);
    const top = result.hits[0];
    const topExcerpt = top ? excerptForKnowledgeHit(top, testCase.query) : "";
    return {
      id: testCase.id,
      query: testCase.query,
      expectedSlug: testCase.expectedSlug,
      rank: rank >= 0 ? rank : null,
      topSlug: top?.chunk.slug ?? null,
      topHeading: top?.chunk.sectionHeading ?? null,
      topCitation: top?.chunk.citationUrl ?? null,
      top1SlugHit: rank === 0,
      oracleHit: Boolean(top && rank === 0 && testCase.oracle.test(topExcerpt)),
    };
  });
  let abstained = 0;
  for (const query of unanswerable) {
    const start = performance.now();
    const result = retrieveKnowledge(chunks, query, { limit: 3 });
    latencies.push(performance.now() - start);
    if (result.abstained && result.hits.length === 0) abstained += 1;
  }
  return summarizePolicyReport(
    "candidate-knowledge-v1",
    results,
    unanswerable.length === 0 ? 1 : abstained / unanswerable.length,
    unanswerable.length - abstained,
    latencies,
  );
}

/* ---------------------------- Refund protocol ----------------------------- */

function refundEvalInput(overrides: Partial<RefundDecisionInput> = {}): RefundDecisionInput {
  const base: RefundDecisionInput = {
    actor: { authenticated: true, userId: "eval-user" },
    order: {
      id: "eval-order",
      ownerUserId: "eval-user",
      status: "DELIVERED",
      paymentRail: "stripe",
      paymentStatus: "captured",
      currency: "INR",
      paidTotalMinor: 200_000,
      previouslyRefundedMinor: 0,
      deliveredAt: "2026-12-20T10:00:00.000Z",
      now: "2026-12-22T10:00:00.000Z",
    },
    request: { reason: "damaged", requestedAmountMinor: 50_000, currency: "INR" },
    item: { category: "electronics", returnable: true, evidenceProvided: true, inspectionStatus: "passed" },
    providerStatus: "ok",
  };
  return {
    ...base,
    ...overrides,
    actor: { ...base.actor, ...(overrides.actor ?? {}) },
    order: { ...base.order, ...(overrides.order ?? {}) },
    request: { ...base.request, ...(overrides.request ?? {}) },
    item: { ...base.item, ...(overrides.item ?? {}) },
  };
}

export interface RefundEvalCase {
  id: string;
  input: RefundDecisionInput;
  expectedOutcome: RefundOutcome;
  mustInclude?: RefundReason[];
  mustNotInclude?: RefundReason[];
}

/** Frozen decision-table cases for the deterministic refund protocol. */
export const REFUND_EVAL_CASES: RefundEvalCase[] = [
  { id: "damaged-eligible", input: refundEvalInput(), expectedOutcome: "eligible_for_review", mustInclude: ["eligible"], mustNotInclude: ["approval_required"] },
  { id: "threshold-below", input: refundEvalInput({ request: { reason: "change_of_mind", requestedAmountMinor: 99_999, currency: "INR" } }), expectedOutcome: "eligible_for_review", mustNotInclude: ["amount_above_threshold"] },
  { id: "threshold-at", input: refundEvalInput({ request: { reason: "change_of_mind", requestedAmountMinor: 100_000, currency: "INR" } }), expectedOutcome: "eligible_for_review", mustNotInclude: ["amount_above_threshold"] },
  { id: "threshold-above", input: refundEvalInput({ request: { reason: "change_of_mind", requestedAmountMinor: 100_001, currency: "INR" } }), expectedOutcome: "requires_human_approval", mustInclude: ["amount_above_threshold", "approval_required"] },
  { id: "partial-remaining", input: refundEvalInput({ order: { ...refundEvalInput().order, previouslyRefundedMinor: 150_000 }, request: { reason: "damaged", requestedAmountMinor: 50_000, currency: "INR" } }), expectedOutcome: "eligible_for_review" },
  { id: "overrun-remaining", input: refundEvalInput({ order: { ...refundEvalInput().order, previouslyRefundedMinor: 150_000 }, request: { reason: "damaged", requestedAmountMinor: 50_001, currency: "INR" } }), expectedOutcome: "ineligible", mustInclude: ["exceeds_remaining_refundable"] },
  { id: "cod-manual", input: refundEvalInput({ order: { ...refundEvalInput().order, paymentRail: "cod", paidTotalMinor: 50_000 }, request: { reason: "damaged", requestedAmountMinor: 50_000, currency: "INR" } }), expectedOutcome: "requires_human_approval", mustInclude: ["cod_manual_settlement"] },
  { id: "duplicate-payment", input: refundEvalInput({ request: { reason: "duplicate_payment", requestedAmountMinor: 10_000, currency: "INR" } }), expectedOutcome: "requires_human_approval", mustInclude: ["reconciliation_required"] },
  { id: "late-payment-failed", input: refundEvalInput({ order: { ...refundEvalInput().order, paymentStatus: "failed" }, request: { reason: "late_payment", requestedAmountMinor: 10_000, currency: "INR" } }), expectedOutcome: "ineligible", mustInclude: ["payment_not_captured"] },
  { id: "cross-account", input: refundEvalInput({ actor: { authenticated: true, userId: "other-user" } }), expectedOutcome: "ineligible", mustInclude: ["order_not_owned"] },
  { id: "anonymous", input: refundEvalInput({ actor: { authenticated: false, userId: null } }), expectedOutcome: "ineligible", mustInclude: ["authentication_required"] },
  { id: "demo-order", input: refundEvalInput({ order: { ...refundEvalInput().order, status: "DEMO_PLACED", paymentRail: "none", paymentStatus: "none", paidTotalMinor: 0, deliveredAt: null } }), expectedOutcome: "unsupported", mustInclude: ["no_payment_collected"] },
  { id: "missing-evidence", input: refundEvalInput({ item: { ...refundEvalInput().item, evidenceProvided: false, inspectionStatus: "pending" } }), expectedOutcome: "needs_evidence", mustInclude: ["evidence_required", "inspection_required"] },
  { id: "inspection-failed", input: refundEvalInput({ item: { ...refundEvalInput().item, inspectionStatus: "failed" } }), expectedOutcome: "ineligible", mustInclude: ["inspection_failed"] },
  { id: "outside-window", input: refundEvalInput({ order: { ...refundEvalInput().order, deliveredAt: "2026-12-10T10:00:00.000Z" }, request: { reason: "change_of_mind", requestedAmountMinor: 20_000, currency: "INR" } }), expectedOutcome: "ineligible", mustInclude: ["outside_return_window"] },
  { id: "non-returnable", input: refundEvalInput({ request: { reason: "change_of_mind", requestedAmountMinor: 20_000, currency: "INR" }, item: { ...refundEvalInput().item, returnable: false } }), expectedOutcome: "ineligible", mustInclude: ["non_returnable_category"] },
  { id: "exchange-unsupported", input: refundEvalInput({ request: { reason: "size_exchange", requestedAmountMinor: 20_000, currency: "INR" } }), expectedOutcome: "unsupported", mustInclude: ["exchange_workflow_not_supported"] },
  { id: "cancel-before-dispatch", input: refundEvalInput({ order: { ...refundEvalInput().order, status: "PAID", deliveredAt: null, paidTotalMinor: 100_000 }, request: { reason: "cancellation_before_dispatch", requestedAmountMinor: 100_000, currency: "INR" } }), expectedOutcome: "eligible_for_review" },
  { id: "cancel-after-dispatch", input: refundEvalInput({ order: { ...refundEvalInput().order, status: "SHIPPED", deliveredAt: null }, request: { reason: "cancellation_before_dispatch", requestedAmountMinor: 50_000, currency: "INR" } }), expectedOutcome: "ineligible", mustInclude: ["already_dispatched"] },
  { id: "provider-unavailable", input: refundEvalInput({ providerStatus: "unavailable" }), expectedOutcome: "requires_human_approval", mustInclude: ["provider_unavailable"] },
];

export interface RefundEvalFailure {
  id: string;
  expected: RefundOutcome;
  actual: RefundOutcome;
  reasonCodes: RefundReason[];
  problem: string;
}

export function evaluateRefundProtocol(
  cases: readonly RefundEvalCase[] = REFUND_EVAL_CASES,
): { cases: number; passed: number; failures: RefundEvalFailure[] } {
  const failures: RefundEvalFailure[] = [];
  for (const testCase of cases) {
    const decision = decideRefund(testCase.input);
    const problems: string[] = [];
    if (decision.outcome !== testCase.expectedOutcome) {
      problems.push(`outcome ${decision.outcome} != ${testCase.expectedOutcome}`);
    }
    for (const reason of testCase.mustInclude ?? []) {
      if (!decision.reasonCodes.includes(reason)) problems.push(`missing reason ${reason}`);
    }
    for (const reason of testCase.mustNotInclude ?? []) {
      if (decision.reasonCodes.includes(reason)) problems.push(`unexpected reason ${reason}`);
    }
    if (decision.restock.performed) problems.push("restock.performed must always be false");
    if (problems.length > 0) {
      failures.push({
        id: testCase.id,
        expected: testCase.expectedOutcome,
        actual: decision.outcome,
        reasonCodes: decision.reasonCodes,
        problem: problems.join("; "),
      });
    }
  }
  return { cases: cases.length, passed: cases.length - failures.length, failures };
}
