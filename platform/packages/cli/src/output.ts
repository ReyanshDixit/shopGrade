import type { AuditReport, CheckImpact } from "@shopgrade/core";
import { sortChecksForAction } from "@shopgrade/core";
import type { CrawlReport } from "./crawl";

const ANSI = {
  reset: "\u001b[0m",
  bold: "\u001b[1m",
  dim: "\u001b[2m",
  green: "\u001b[32m",
  yellow: "\u001b[33m",
  red: "\u001b[31m",
  cyan: "\u001b[36m",
};

export type Paint = (text: string, color: keyof typeof ANSI) => string;

export function makePaint(enabled: boolean): Paint {
  return (text, color) => (enabled ? `${ANSI[color]}${text}${ANSI.reset}` : text);
}

const GRADE_COLOR: Record<string, keyof typeof ANSI> = { A: "green", B: "green", C: "yellow", D: "yellow", F: "red" };
const STATUS_COLOR: Record<string, keyof typeof ANSI> = { pass: "green", warn: "yellow", fail: "red", skip: "dim" };

function statusLabel(status: string): string {
  return status === "pass" ? "PASS" : status === "warn" ? "WARN" : status === "fail" ? "FAIL" : "SKIP";
}

export function formatHumanReport(report: AuditReport, paint: Paint): string {
  const lines: string[] = [];
  const target = report.host ?? report.url ?? "HTML snapshot";
  const confidence = `${Math.round(report.score.confidence * 100)}%`;
  lines.push("");
  lines.push(`${paint("ShopGrade", "bold")} ${paint("audit", "dim")} ${paint(target, "bold")}`);
  lines.push(
    `${paint(String(report.score.overall), GRADE_COLOR[report.score.grade] ?? "bold")}/100  Grade ${paint(report.score.grade, GRADE_COLOR[report.score.grade] ?? "bold")}  ${paint(`confidence ${confidence}`, "dim")}  ${paint(`mode ${report.mode}`, "dim")}`,
  );
  lines.push(
    paint(
      `${report.summary.passed} passed · ${report.summary.warnings} warnings · ${report.summary.failed} failed · ${report.summary.skipped} skipped`,
      "dim",
    ),
  );
  lines.push("");
  for (const category of report.score.categories) {
    const score = category.score === null ? " n/a" : `${String(Math.round(category.score)).padStart(3)}/100`;
    const status = statusLabel(category.status);
    const bar = category.score === null ? "  (skipped)" : "";
    lines.push(
      `  ${category.label.padEnd(16)} ${score}  ${paint(status.padEnd(4), (STATUS_COLOR[category.status] ?? "dim") as keyof typeof ANSI)}  ${bar}`,
    );
  }

  const actionable = sortChecksForAction(report.checks).filter((check) => check.status === "fail" || check.status === "warn");
  lines.push("");
  if (actionable.length === 0) {
    lines.push(paint("No failed or warning checks. Nothing to fix from this run.", "green"));
  } else {
    lines.push(paint(`Top fixes (${actionable.length} actionable ${actionable.length === 1 ? "check" : "checks"})`, "bold"));
    for (const check of actionable.slice(0, 8)) {
      const impact = check.impact.toUpperCase();
      lines.push(
        `  ${paint(statusLabel(check.status).padEnd(4), STATUS_COLOR[check.status] as keyof typeof ANSI)} ${paint(impact.padEnd(8), "cyan")} ${check.title}`,
      );
      if (check.evidence[0]) {
        lines.push(`       ${paint(`${check.evidence[0].label}: ${check.evidence[0].value}`, "dim")}`);
      }
      if (check.recommendation) lines.push(`       Fix: ${check.recommendation}`);
    }
    if (actionable.length > 8) lines.push(paint(`  …and ${actionable.length - 8} more in the full report.`, "dim"));
  }
  if (report.aiReview) {
    lines.push("");
    lines.push(paint(`AI review (${report.aiReview.provider} · ${report.aiReview.model})`, "bold"));
    for (const line of report.aiReview.text.split("\n")) lines.push(`  ${line}`);
  }
  lines.push("");
  lines.push(paint(`Report ${report.id} · engine ${report.engineVersion} · ${report.auditedAt}`, "dim"));
  lines.push("");
  return lines.join("\n");
}

export function formatHumanCrawl(report: CrawlReport, paint: Paint): string {
  const lines: string[] = [];
  const confidence = `${Math.round(report.confidence * 100)}%`;
  lines.push("");
  lines.push(`${paint("ShopGrade", "bold")} ${paint("crawl", "dim")} ${paint(report.startUrl, "bold")}`);
  lines.push(
    report.averageScore === null
      ? `${paint("n/a", "dim")}/100  ${paint(`confidence ${confidence}`, "dim")}`
      : `${paint(String(report.averageScore), GRADE_COLOR[report.grade ?? "F"] ?? "bold")}/100  Grade ${paint(report.grade ?? "-", GRADE_COLOR[report.grade ?? "F"] ?? "bold")}  ${paint(`confidence ${confidence}`, "dim")}`,
  );
  lines.push(
    paint(
      `${report.pageCount} page(s) audited · ${report.failedCount} failed · ${report.summary.passed} passed · ${report.summary.warnings} warnings · ${report.summary.failed} failed · ${report.summary.skipped} skipped`,
      "dim",
    ),
  );
  lines.push("");
  lines.push(paint("Pages", "bold"));
  for (const page of report.pages) {
    const grade = page.report.score.grade;
    lines.push(
      `  ${paint(String(page.report.score.overall).padStart(3), GRADE_COLOR[grade] ?? "bold")}/100 ${paint(grade, GRADE_COLOR[grade] ?? "bold")}  ${page.report.url ?? page.url}`,
    );
  }
  if (report.failed.length > 0) {
    lines.push("");
    lines.push(paint("Failed pages", "bold"));
    for (const failure of report.failed) {
      lines.push(`  ${paint("FAIL", "red")} ${failure.url} ${paint(`— ${failure.error}`, "dim")}`);
    }
  }
  lines.push("");
  lines.push(paint("Category averages", "bold"));
  for (const category of report.categories) {
    const score = category.score === null ? " n/a" : `${String(Math.round(category.score)).padStart(3)}/100`;
    lines.push(
      `  ${category.label.padEnd(16)} ${score}  ${paint(statusLabel(category.status).padEnd(4), (STATUS_COLOR[category.status] ?? "dim") as keyof typeof ANSI)}`,
    );
  }
  lines.push("");
  lines.push(paint(`Crawled ${report.crawledAt} · engine ${report.engineVersion}`, "dim"));
  lines.push("");
  return lines.join("\n");
}

export function formatMarkdownCrawl(report: CrawlReport): string {
  const lines: string[] = [];
  lines.push(`# ShopGrade crawl: ${report.startUrl}`);
  lines.push("");
  lines.push(
    `**Pages audited:** ${report.pageCount} · **Failed:** ${report.failedCount} · **Average score:** ${report.averageScore === null ? "n/a" : `${report.averageScore}/100`}${report.grade ? ` (Grade ${report.grade})` : ""} · **Confidence:** ${Math.round(report.confidence * 100)}%`,
  );
  lines.push(
    `**Checks:** ${report.summary.passed} passed, ${report.summary.warnings} warnings, ${report.summary.failed} failed, ${report.summary.skipped} skipped`,
  );
  lines.push(`**Crawled:** ${report.crawledAt} · **Engine:** ${report.engineVersion}`);
  lines.push("");
  lines.push("## Pages");
  lines.push("");
  lines.push("| URL | Score | Grade | Passed | Warnings | Failed | Skipped |");
  lines.push("| --- | ---: | :---: | ---: | ---: | ---: | ---: |");
  for (const page of report.pages) {
    lines.push(
      `| ${page.report.url ?? page.url} | ${page.report.score.overall}/100 | ${page.report.score.grade} | ${page.report.summary.passed} | ${page.report.summary.warnings} | ${page.report.summary.failed} | ${page.report.summary.skipped} |`,
    );
  }
  lines.push("");
  lines.push("## Category averages");
  lines.push("");
  lines.push("| Category | Average score | Weight | Passed | Warnings | Failed | Skipped |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const category of report.categories) {
    lines.push(
      `| ${category.label} | ${category.score === null ? "n/a" : `${category.score}/100`} | ${Math.round(category.weight * 100)}% | ${category.checks.passed} | ${category.checks.warnings} | ${category.checks.failed} | ${category.checks.skipped} |`,
    );
  }
  if (report.failed.length > 0) {
    lines.push("");
    lines.push("## Failed pages");
    lines.push("");
    for (const failure of report.failed) lines.push(`- ${failure.url}: ${failure.error}`);
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

export interface GateResult {
  ok: boolean;
  reasons: string[];
}

const IMPACT_RANK: Record<CheckImpact, number> = { low: 1, medium: 2, high: 3, critical: 4 };

export interface GateOptions {
  minScore: number | null;
  maxSkipRatio: number | null;
  failOn: CheckImpact | null;
}

export function evaluateGates(report: AuditReport, gates: GateOptions): GateResult {
  const reasons: string[] = [];
  if (gates.minScore !== null && report.score.overall < gates.minScore) {
    reasons.push(`overall score ${report.score.overall} is below --min-score ${gates.minScore}`);
  }
  if (gates.maxSkipRatio !== null) {
    const skippedWeightRatio = 1 - report.score.confidence;
    if (skippedWeightRatio > gates.maxSkipRatio + 1e-9) {
      reasons.push(
        `skipped check weight is ${Math.round(skippedWeightRatio * 100)}%, above --max-skip-ratio ${Math.round(gates.maxSkipRatio * 100)}%`,
      );
    }
  }
  if (gates.failOn !== null) {
    const failed = report.checks.filter(
      (check) => check.status === "fail" && IMPACT_RANK[check.impact] >= IMPACT_RANK[gates.failOn as CheckImpact],
    );
    if (failed.length > 0) {
      reasons.push(
        `${failed.length} ${gates.failOn}-or-higher impact ${failed.length === 1 ? "check failed" : "checks failed"}: ${failed
          .map((check) => check.title)
          .join("; ")}`,
      );
    }
  }
  return { ok: reasons.length === 0, reasons };
}
