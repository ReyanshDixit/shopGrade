import type {
  AuditCheckResult,
  CategoryScore,
  CheckCategory,
  CheckStatus,
  Grade,
  ScoreSummary,
} from "./types";

export const CATEGORY_ORDER: readonly CheckCategory[] = [
  "performance",
  "seo",
  "content",
  "accessibility",
  "shopify",
  "trust",
];

export const CATEGORY_LABELS: Record<CheckCategory, string> = {
  performance: "Performance",
  seo: "SEO",
  content: "Content & links",
  accessibility: "Accessibility",
  shopify: "Shopify hygiene",
  trust: "Trust & privacy",
};

export const CATEGORY_WEIGHTS: Record<CheckCategory, number> = {
  performance: 0.25,
  seo: 0.2,
  content: 0.15,
  accessibility: 0.15,
  shopify: 0.15,
  trust: 0.1,
};

export const SCORING_VERSION = "2026.2";

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 100) return 100;
  return value;
}

export function roundScore(value: number): number {
  return Math.round(clampScore(value));
}

export interface WeightedEntry {
  score: number | null;
  weight: number;
}

export interface WeightedScoreResult {
  score: number | null;
  evaluatedWeight: number;
  totalWeight: number;
}

/**
 * Weighted average over entries that have a real score. Entries with a null
 * score are treated as not applicable and removed from the denominator, so
 * missing field data never silently lowers a store's score.
 */
export function weightedScore(entries: readonly WeightedEntry[]): WeightedScoreResult {
  let numerator = 0;
  let evaluatedWeight = 0;
  let totalWeight = 0;
  for (const entry of entries) {
    if (!Number.isFinite(entry.weight) || entry.weight <= 0) continue;
    if (entry.score !== null && !Number.isFinite(entry.score)) continue;
    totalWeight += entry.weight;
    if (entry.score === null) continue;
    numerator += clampScore(entry.score) * entry.weight;
    evaluatedWeight += entry.weight;
  }
  if (evaluatedWeight <= 0) {
    return { score: null, evaluatedWeight: 0, totalWeight };
  }
  return {
    score: numerator / evaluatedWeight,
    evaluatedWeight,
    totalWeight,
  };
}

export function statusFromScore(score: number): Exclude<CheckStatus, "skip"> {
  if (score >= 85) return "pass";
  if (score >= 65) return "warn";
  return "fail";
}

export function categoryStatusFromScore(score: number | null): CategoryScore["status"] {
  if (score === null) return "skip";
  return statusFromScore(score);
}

export function gradeFromScore(score: number): Grade {
  const value = clampScore(score);
  if (value >= 90) return "A";
  if (value >= 80) return "B";
  if (value >= 65) return "C";
  if (value >= 50) return "D";
  return "F";
}

export function summarizeCategories(
  checks: readonly AuditCheckResult[],
  weights: Record<CheckCategory, number> = CATEGORY_WEIGHTS,
): CategoryScore[] {
  return CATEGORY_ORDER.map((category) => {
    const relevant = checks.filter((check) => check.category === category);
    const weighted = weightedScore(
      relevant.map((check) => ({ score: check.status === "skip" ? null : check.score, weight: check.weight })),
    );
    const score = weighted.score === null ? null : roundScore(weighted.score);
    return {
      category,
      label: CATEGORY_LABELS[category],
      score,
      weight: weights[category] ?? 0,
      status: categoryStatusFromScore(score),
      checks: {
        total: relevant.length,
        evaluated: relevant.filter((check) => check.status !== "skip").length,
        passed: relevant.filter((check) => check.status === "pass").length,
        warnings: relevant.filter((check) => check.status === "warn").length,
        failed: relevant.filter((check) => check.status === "fail").length,
        skipped: relevant.filter((check) => check.status === "skip").length,
      },
    };
  });
}

/**
 * Overall score is the weighted average of the category scores that could be
 * evaluated. Confidence is the share of check weight that produced a real
 * score (evaluated vs total), which drops when field metrics are missing or
 * checks are skipped. Category weights drive the overall score; confidence
 * reflects how complete the evidence is.
 */
export function buildScoreSummary(
  checks: readonly AuditCheckResult[],
  weights: Record<CheckCategory, number> = CATEGORY_WEIGHTS,
): ScoreSummary {
  const categories = summarizeCategories(checks, weights);
  const overallWeighted = weightedScore(
    categories.map((category) => ({ score: category.score, weight: category.weight })),
  );
  const overall = overallWeighted.score === null ? 0 : roundScore(overallWeighted.score);
  const checkCoverage = weightedScore(
    checks
      .filter((check) => Number.isFinite(check.weight) && check.weight > 0)
      .map((check) => ({ score: check.status === "skip" ? null : 1, weight: check.weight })),
  );
  const confidence = checkCoverage.totalWeight > 0 ? checkCoverage.evaluatedWeight / checkCoverage.totalWeight : 0;
  return {
    overall,
    grade: gradeFromScore(overall),
    confidence: Math.round(confidence * 1000) / 1000,
    categories,
  };
}

export function countChecks(checks: readonly AuditCheckResult[]): {
  passed: number;
  warnings: number;
  failed: number;
  skipped: number;
} {
  return {
    passed: checks.filter((check) => check.status === "pass").length,
    warnings: checks.filter((check) => check.status === "warn").length,
    failed: checks.filter((check) => check.status === "fail").length,
    skipped: checks.filter((check) => check.status === "skip").length,
  };
}
