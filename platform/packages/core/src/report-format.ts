import { CATEGORY_LABELS } from "./scoring";
import type { AuditCheckResult, AuditReport, CheckStatus } from "./types";

const STATUS_LABEL: Record<CheckStatus, string> = {
  pass: "PASS",
  warn: "WARN",
  fail: "FAIL",
  skip: "SKIP",
};

const IMPACT_RANK: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };

export function sortChecksForAction(checks: readonly AuditCheckResult[]): AuditCheckResult[] {
  const statusRank: Record<CheckStatus, number> = { fail: 0, warn: 1, skip: 2, pass: 3 };
  return [...checks].sort((a, b) => {
    const byStatus = statusRank[a.status] - statusRank[b.status];
    if (byStatus !== 0) return byStatus;
    const byImpact = (IMPACT_RANK[b.impact] ?? 0) - (IMPACT_RANK[a.impact] ?? 0);
    if (byImpact !== 0) return byImpact;
    return b.weight - a.weight;
  });
}

function renderCheck(check: AuditCheckResult, headingLevel: string): string[] {
  const score = check.score === null ? "n/a" : `${Math.round(check.score)}/100`;
  const lines: string[] = [];
  lines.push(`${headingLevel} [${STATUS_LABEL[check.status]}] ${check.title} (${score}, ${check.impact} impact)`);
  lines.push("");
  lines.push(check.summary);
  if (check.evidence.length > 0) {
    lines.push("");
    for (const item of check.evidence) {
      lines.push(`- **${item.label}:** ${item.value}`);
    }
  }
  if (check.recommendation) {
    lines.push("");
    lines.push(`**Recommendation:** ${check.recommendation}`);
  }
  return lines;
}

export function renderMarkdownReport(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(`# ShopGrade audit: ${report.host ?? report.url ?? "HTML snapshot"}`);
  lines.push("");
  lines.push(
    `**Overall score:** ${report.score.overall}/100 (Grade ${report.score.grade}) · **Confidence:** ${Math.round(report.score.confidence * 100)}% · **Mode:** ${report.mode}`,
  );
  if (report.url) lines.push(`**URL:** ${report.url}`);
  lines.push(`**Audited:** ${report.auditedAt} · **Engine:** ${report.engineVersion} · **Report ID:** ${report.id}`);
  lines.push(`**Checks:** ${report.summary.passed} passed, ${report.summary.warnings} warnings, ${report.summary.failed} failed, ${report.summary.skipped} skipped`);
  lines.push("");
  lines.push("## Category scores");
  lines.push("");
  lines.push("| Category | Score | Weight | Passed | Warnings | Failed | Skipped |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const category of report.score.categories) {
    lines.push(
      `| ${category.label} | ${category.score === null ? "n/a" : `${category.score}/100`} | ${Math.round(category.weight * 100)}% | ${category.checks.passed} | ${category.checks.warnings} | ${category.checks.failed} | ${category.checks.skipped} |`,
    );
  }
  if (report.summary.criticalFindings.length > 0) {
    lines.push("");
    lines.push("## Critical findings");
    lines.push("");
    for (const finding of report.summary.criticalFindings) lines.push(`- ${finding}`);
  }
  lines.push("");
  lines.push("## Prioritized issues");
  const actionable = sortChecksForAction(report.checks).filter((check) => check.status === "fail" || check.status === "warn");
  if (actionable.length === 0) {
    lines.push("");
    lines.push("No failed or warning checks in this audit.");
  }
  for (const check of actionable) {
    lines.push("");
    lines.push(`### ${CATEGORY_LABELS[check.category]} · [${STATUS_LABEL[check.status]}] ${check.title}`);
    lines.push("");
    lines.push(check.summary);
    if (check.evidence.length > 0) {
      lines.push("");
      for (const item of check.evidence) lines.push(`- **${item.label}:** ${item.value}`);
    }
    if (check.recommendation) {
      lines.push("");
      lines.push(`**Fix:** ${check.recommendation}`);
    }
  }
  const passed = report.checks.filter((check) => check.status === "pass");
  if (passed.length > 0) {
    lines.push("");
    lines.push("## Passed checks");
    lines.push("");
    for (const check of passed) lines.push(`- ${check.title}: ${check.summary}`);
  }
  const skipped = report.checks.filter((check) => check.status === "skip");
  if (skipped.length > 0) {
    lines.push("");
    lines.push("## Skipped checks");
    lines.push("");
    for (const check of skipped) lines.push(`- ${check.title}: ${check.summary}`);
  }
  if (report.aiReview) {
    lines.push("");
    lines.push(`## AI review (${report.aiReview.provider} · ${report.aiReview.model})`);
    lines.push("");
    lines.push(report.aiReview.text);
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

export function renderJsonReport(report: AuditReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function renderSingleCheck(check: AuditCheckResult): string {
  return renderCheck(check, "###").join("\n");
}
