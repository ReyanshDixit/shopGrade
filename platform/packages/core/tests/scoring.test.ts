import { describe, expect, it } from "vitest";
import {
  buildScoreSummary,
  CATEGORY_ORDER,
  CATEGORY_WEIGHTS,
  categoryStatusFromScore,
  clampScore,
  countChecks,
  gradeFromScore,
  roundScore,
  statusFromScore,
  summarizeCategories,
  weightedScore,
  type AuditCheckResult,
  type CheckCategory,
  type CheckStatus,
} from "../src/index";

function check(
  category: CheckCategory,
  score: number | null,
  overrides: Partial<AuditCheckResult> = {},
): AuditCheckResult {
  const status: CheckStatus = overrides.status ?? (score === null ? "skip" : statusFromScore(score));
  return {
    id: overrides.id ?? `${category}.${Math.random().toString(36).slice(2)}`,
    category,
    title: overrides.title ?? "Check",
    status,
    score,
    weight: overrides.weight ?? 1,
    impact: overrides.impact ?? "medium",
    summary: "summary",
    recommendation: null,
    evidence: [],
    ...overrides,
  };
}

describe("weightedScore", () => {
  it("computes a weighted average and ignores skipped (null) entries", () => {
    const result = weightedScore([
      { score: 100, weight: 3 },
      { score: 50, weight: 1 },
      { score: null, weight: 5 },
    ]);
    expect(result.score).toBeCloseTo(87.5, 5);
    expect(result.evaluatedWeight).toBe(4);
    expect(result.totalWeight).toBe(9);
  });

  it("returns null when every entry is skipped or zero weighted", () => {
    expect(weightedScore([{ score: null, weight: 3 }])).toEqual({ score: null, evaluatedWeight: 0, totalWeight: 3 });
    expect(weightedScore([])).toEqual({ score: null, evaluatedWeight: 0, totalWeight: 0 });
    expect(weightedScore([{ score: 90, weight: 0 }]).score).toBeNull();
    expect(weightedScore([{ score: 90, weight: -2 }])).toEqual({ score: null, evaluatedWeight: 0, totalWeight: 0 });
  });

  it("ignores non-finite weights and scores", () => {
    const result = weightedScore([
      { score: 80, weight: Number.NaN },
      { score: Number.POSITIVE_INFINITY, weight: 2 },
      { score: 60, weight: 2 },
      { score: 100, weight: Number.POSITIVE_INFINITY },
    ]);
    expect(result).toEqual({ score: 60, evaluatedWeight: 2, totalWeight: 2 });
  });

  it("clamps out-of-range scores before averaging", () => {
    const result = weightedScore([
      { score: 140, weight: 1 },
      { score: -20, weight: 1 },
    ]);
    expect(result.score).toBe(50);
  });
});

describe("grade and status thresholds", () => {
  it("maps scores to letter grades at exact boundaries", () => {
    expect(gradeFromScore(100)).toBe("A");
    expect(gradeFromScore(90)).toBe("A");
    expect(gradeFromScore(89.99)).toBe("B");
    expect(gradeFromScore(80)).toBe("B");
    expect(gradeFromScore(79.99)).toBe("C");
    expect(gradeFromScore(65)).toBe("C");
    expect(gradeFromScore(64.99)).toBe("D");
    expect(gradeFromScore(50)).toBe("D");
    expect(gradeFromScore(49.99)).toBe("F");
    expect(gradeFromScore(-10)).toBe("F");
  });

  it("maps check scores to pass / warn / fail at exact boundaries", () => {
    expect(statusFromScore(100)).toBe("pass");
    expect(statusFromScore(85)).toBe("pass");
    expect(statusFromScore(84.99)).toBe("warn");
    expect(statusFromScore(65)).toBe("warn");
    expect(statusFromScore(64.99)).toBe("fail");
    expect(statusFromScore(0)).toBe("fail");
    expect(categoryStatusFromScore(null)).toBe("skip");
    expect(categoryStatusFromScore(90)).toBe("pass");
  });

  it("clamps and rounds scores safely", () => {
    expect(clampScore(Number.NaN)).toBe(0);
    expect(clampScore(120)).toBe(100);
    expect(clampScore(-5)).toBe(0);
    expect(roundScore(79.6)).toBe(80);
    expect(roundScore(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("buildScoreSummary", () => {
  it("re-normalizes overall score when a category is entirely skipped", () => {
    const checks = [
      check("performance", 100, { weight: 1 }),
      check("seo", 50, { weight: 1 }),
      check("shopify", null, { weight: 1 }),
      check("trust", 100, { weight: 1 }),
    ];
    const summary = buildScoreSummary(checks);
    const shopify = summary.categories.find((category) => category.category === "shopify");
    expect(shopify?.score).toBeNull();
    expect(shopify?.status).toBe("skip");
    const expected = Math.round((0.25 * 100 + 0.2 * 50 + 0.1 * 100) / 0.55);
    expect(summary.overall).toBe(expected);
    expect(summary.grade).toBe("B");
    expect(summary.confidence).toBeCloseTo(0.75, 3);
  });

  it("returns overall 0, grade F and confidence 0 when everything is skipped", () => {
    const summary = buildScoreSummary([check("performance", null), check("seo", null)]);
    expect(summary.overall).toBe(0);
    expect(summary.grade).toBe("F");
    expect(summary.confidence).toBe(0);
    expect(summary.categories.every((category) => category.status === "skip")).toBe(true);
  });

  it("uses category weights, not check counts, for the overall score", () => {
    const checks = [
      check("performance", 100, { weight: 3 }),
      check("performance", 100, { weight: 1 }),
      check("seo", 0, { weight: 10 }),
      check("shopify", 100, { weight: 1 }),
      check("trust", 100, { weight: 1 }),
    ];
    const summary = buildScoreSummary(checks);
    const expected = Math.round((0.25 * 100 + 0.2 * 0 + 0.15 * 100 + 0.1 * 100) / 0.7);
    expect(summary.overall).toBe(expected);
    expect(summary.grade).toBe("C");
  });

  it("computes confidence from evaluated check weight, including partial skips inside a category", () => {
    const checks = [
      check("performance", 100, { weight: 6 }),
      check("performance", null, { weight: 4 }),
      check("seo", 80, { weight: 10 }),
    ];
    const summary = buildScoreSummary(checks);
    expect(summary.confidence).toBeCloseTo(0.8, 3);
    expect(summary.categories.find((category) => category.category === "performance")?.score).toBe(100);
  });

  it("normalizes custom weights and ignores zero or negative category weights", () => {
    const weights: Record<CheckCategory, number> = {
      performance: 2,
      seo: 1,
      content: 0,
      accessibility: 0,
      shopify: 0,
      trust: -5,
    };
    const checks = [
      check("performance", 80),
      check("seo", 50),
      check("shopify", 0),
      check("trust", 0),
    ];
    const summary = buildScoreSummary(checks, weights);
    expect(summary.overall).toBe(70);
    expect(summary.grade).toBe("C");
    const shopify = summary.categories.find((category) => category.category === "shopify");
    expect(shopify?.score).toBe(0);
    expect(summary.categories.find((category) => category.category === "trust")?.weight).toBe(-5);
  });

  it("returns all six categories in canonical order with accurate check counts", () => {
    const checks = [
      check("trust", 100, { status: "pass" }),
      check("seo", 70, { status: "warn" }),
      check("seo", 30, { status: "fail" }),
      check("performance", null, { status: "skip" }),
      check("shopify", 100, { status: "pass" }),
    ];
    const categories = summarizeCategories(checks);
    expect(categories.map((category) => category.category)).toEqual([...CATEGORY_ORDER]);
    const seo = categories.find((category) => category.category === "seo");
    expect(seo?.score).toBe(50);
    expect(seo?.status).toBe("fail");
    expect(seo?.checks).toEqual({ total: 2, evaluated: 2, passed: 0, warnings: 1, failed: 1, skipped: 0 });
    const performance = categories.find((category) => category.category === "performance");
    expect(performance?.checks).toEqual({ total: 1, evaluated: 0, passed: 0, warnings: 0, failed: 0, skipped: 1 });
    expect(categories.every((category) => Math.abs(CATEGORY_WEIGHTS[category.category] - category.weight) < 1e-9)).toBe(true);
  });

  it("returns sensible empty summary for no checks", () => {
    const summary = buildScoreSummary([]);
    expect(summary.overall).toBe(0);
    expect(summary.grade).toBe("F");
    expect(summary.confidence).toBe(0);
    expect(summary.categories).toHaveLength(6);
    expect(summary.categories.every((category) => category.score === null)).toBe(true);
  });

  it("counts checks by status", () => {
    expect(
      countChecks([
        check("seo", 100, { status: "pass" }),
        check("seo", 70, { status: "warn" }),
        check("seo", 30, { status: "fail" }),
        check("seo", null, { status: "skip" }),
        check("seo", 100, { status: "pass" }),
      ]),
    ).toEqual({ passed: 2, warnings: 1, failed: 1, skipped: 1 });
  });
});
