import { CATEGORY_LABELS, CATEGORY_ORDER } from "./scoring";
import type { AuditCheckResult, AuditReport, CheckCategory, CheckStatus } from "./types";

export type ChangeDirection = "improved" | "regressed" | "unchanged" | "added" | "removed";

export interface CheckChange {
  id: string;
  title: string;
  category: CheckCategory;
  impact: AuditCheckResult["impact"];
  before: CheckStatus | null;
  after: CheckStatus | null;
  beforeScore: number | null;
  afterScore: number | null;
  change: ChangeDirection;
}

export interface CategoryChange {
  category: CheckCategory;
  label: string;
  before: number | null;
  after: number | null;
  delta: number | null;
  change: ChangeDirection;
}

export interface CompareReport {
  schemaVersion: 1;
  before: {
    reportId: string;
    url: string | null;
    host: string | null;
    auditedAt: string;
    engineVersion: string;
    overall: number;
    grade: string;
  };
  after: {
    reportId: string;
    url: string | null;
    host: string | null;
    auditedAt: string;
    engineVersion: string;
    overall: number;
    grade: string;
  };
  overall: {
    before: number;
    after: number;
    delta: number;
    change: ChangeDirection;
  };
  categories: CategoryChange[];
  checks: {
    improved: CheckChange[];
    regressed: CheckChange[];
    added: CheckChange[];
    removed: CheckChange[];
    unchanged: CheckChange[];
  };
  summary: {
    improved: number;
    regressed: number;
    added: number;
    removed: number;
    unchanged: number;
  };
}

const STATUS_RANK: Record<CheckStatus, number> = { fail: 0, warn: 1, skip: 2, pass: 3 };

function changeFromDelta(delta: number): ChangeDirection {
  if (delta > 0) return "improved";
  if (delta < 0) return "regressed";
  return "unchanged";
}

function checkChange(before: AuditCheckResult | undefined, after: AuditCheckResult | undefined): CheckChange {
  const source = after ?? before!;
  const base: CheckChange = {
    id: source.id,
    title: source.title,
    category: source.category,
    impact: source.impact,
    before: before?.status ?? null,
    after: after?.status ?? null,
    beforeScore: before?.score ?? null,
    afterScore: after?.score ?? null,
    change: "unchanged",
  };
  if (!before) return { ...base, change: "added" };
  if (!after) return { ...base, change: "removed" };
  if (before.status === "skip" || after.status === "skip") return base;
  const diff = STATUS_RANK[after.status] - STATUS_RANK[before.status];
  return { ...base, change: diff > 0 ? "improved" : diff < 0 ? "regressed" : "unchanged" };
}

/** Compares two saved audit reports by overall score, category scores and per-check status. */
export function compareReports(before: AuditReport, after: AuditReport): CompareReport {
  const overallDelta = after.score.overall - before.score.overall;
  const afterById = new Map(after.checks.map((check) => [check.id, check]));
  const beforeById = new Map(before.checks.map((check) => [check.id, check]));
  const checkOrder: string[] = [];
  for (const check of after.checks) checkOrder.push(check.id);
  for (const check of before.checks) {
    if (!afterById.has(check.id)) checkOrder.push(check.id);
  }

  const buckets: CompareReport["checks"] = {
    improved: [],
    regressed: [],
    added: [],
    removed: [],
    unchanged: [],
  };
  for (const id of checkOrder) {
    const change = checkChange(beforeById.get(id), afterById.get(id));
    buckets[change.change].push(change);
  }

  const categories: CategoryChange[] = CATEGORY_ORDER.map((category) => {
    const beforeScore = before.score.categories.find((item) => item.category === category)?.score ?? null;
    const afterScore = after.score.categories.find((item) => item.category === category)?.score ?? null;
    const delta = beforeScore !== null && afterScore !== null ? afterScore - beforeScore : null;
    return {
      category,
      label: CATEGORY_LABELS[category] ?? category,
      before: beforeScore,
      after: afterScore,
      delta,
      change: delta === null ? "unchanged" : changeFromDelta(delta),
    };
  });

  return {
    schemaVersion: 1,
    before: {
      reportId: before.id,
      url: before.url,
      host: before.host,
      auditedAt: before.auditedAt,
      engineVersion: before.engineVersion,
      overall: before.score.overall,
      grade: before.score.grade,
    },
    after: {
      reportId: after.id,
      url: after.url,
      host: after.host,
      auditedAt: after.auditedAt,
      engineVersion: after.engineVersion,
      overall: after.score.overall,
      grade: after.score.grade,
    },
    overall: {
      before: before.score.overall,
      after: after.score.overall,
      delta: overallDelta,
      change: changeFromDelta(overallDelta),
    },
    categories,
    checks: buckets,
    summary: {
      improved: buckets.improved.length,
      regressed: buckets.regressed.length,
      added: buckets.added.length,
      removed: buckets.removed.length,
      unchanged: buckets.unchanged.length,
    },
  };
}
