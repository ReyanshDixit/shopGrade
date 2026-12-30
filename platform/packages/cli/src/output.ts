import type { AuditReport, CheckImpact } from "@shopgrade/core";
import { sortChecksForAction } from "@shopgrade/core";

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
      `  ${category.label.padEnd(13)} ${score}  ${paint(status.padEnd(4), (STATUS_COLOR[category.status] ?? "dim") as keyof typeof ANSI)}  ${bar}`,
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
