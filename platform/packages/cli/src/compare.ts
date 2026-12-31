import { readFile } from "node:fs/promises";
import {
  compareReports,
  type AuditCheckResult,
  type AuditReport,
  type CategoryChange,
  type ChangeDirection,
  type CheckChange,
  type CheckStatus,
  type CompareReport,
} from "@shopgrade/core";
import type { CompareCommandOptions } from "./args";
import type { Paint } from "./output";

export { compareReports };
export type { CategoryChange, ChangeDirection, CheckChange, CompareReport };

export class CompareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CompareError";
  }
}

function isAuditReportLike(value: unknown): value is AuditReport {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<AuditReport>;
  if (!candidate.score || typeof candidate.score !== "object") return false;
  if (typeof candidate.score.overall !== "number") return false;
  if (!Array.isArray(candidate.score.categories)) return false;
  if (!Array.isArray(candidate.checks)) return false;
  return candidate.checks.every(
    (check) =>
      check &&
      typeof check === "object" &&
      typeof (check as AuditCheckResult).id === "string" &&
      typeof (check as AuditCheckResult).status === "string" &&
      typeof (check as AuditCheckResult).title === "string",
  );
}

export function parseAuditReportJson(text: string, source: string): AuditReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new CompareError(`${source} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isAuditReportLike(parsed)) {
    throw new CompareError(`${source} is not a ShopGrade audit report JSON file. Run "shopgrade audit <target> --json -o report.json" first.`);
  }
  return parsed;
}

export async function loadAuditReport(
  path: string,
  read: (path: string) => Promise<string> = (target) => readFile(target, "utf8"),
): Promise<AuditReport> {
  let text: string;
  try {
    text = await read(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") throw new CompareError(`Report file not found: ${path}`);
    throw new CompareError(`Could not read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return parseAuditReportJson(text, path);
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function formatScore(value: number | null): string {
  return value === null ? "n/a" : String(value);
}

export function formatHumanCompare(result: CompareReport, paint: Paint): string {
  const changeColor: Record<ChangeDirection, "green" | "red" | "cyan" | "dim"> = {
    improved: "green",
    regressed: "red",
    added: "cyan",
    removed: "cyan",
    unchanged: "dim",
  };
  const lines: string[] = [];
  const target = result.after.host ?? result.after.url ?? result.before.host ?? "report";
  lines.push("");
  lines.push(`${paint("ShopGrade", "bold")} ${paint("compare", "dim")} ${paint(target, "bold")}`);
  lines.push(
    paint(`Before ${result.before.overall}/100 (${result.before.grade}) ${result.before.auditedAt} · After ${result.after.overall}/100 (${result.after.grade}) ${result.after.auditedAt}`, "dim"),
  );
  lines.push(
    `Overall  ${result.overall.before} → ${result.overall.after}  ${paint(`(${signed(result.overall.delta)})`, changeColor[result.overall.change])}  ${paint(result.overall.change.toUpperCase(), changeColor[result.overall.change])}`,
  );
  lines.push("");
  lines.push(paint("Categories", "bold"));
  for (const category of result.categories) {
    const delta = category.delta === null ? "n/a" : signed(category.delta);
    lines.push(
      `  ${category.label.padEnd(16)} ${formatScore(category.before).padStart(3)} → ${formatScore(category.after).padStart(3)}  ${paint(delta.padStart(4), changeColor[category.change])}  ${paint(category.change.toUpperCase(), changeColor[category.change])}`,
    );
  }
  lines.push("");
  lines.push(paint("Checks", "bold"));
  const statusLabel = (status: CheckStatus | null): string => (status ?? "—").toUpperCase();
  const renderChecks = (title: keyof CompareReport["checks"], color: "green" | "red" | "cyan"): void => {
    const entries = result.checks[title];
    if (entries.length === 0) return;
    lines.push(`  ${paint(`${title[0]!.toUpperCase()}${title.slice(1)} (${entries.length})`, color)}`);
    for (const entry of entries.slice(0, 12)) {
      const transition =
        title === "added"
          ? `NEW ${statusLabel(entry.after)}`
          : title === "removed"
            ? `REMOVED (was ${statusLabel(entry.before)})`
            : `${statusLabel(entry.before)} → ${statusLabel(entry.after)}`;
      lines.push(`    ${transition.padEnd(18)} ${entry.title} ${paint(`[${entry.id}]`, "dim")}`);
    }
    if (entries.length > 12) lines.push(paint(`    …and ${entries.length - 12} more`, "dim"));
  };
  renderChecks("improved", "green");
  renderChecks("regressed", "red");
  renderChecks("added", "cyan");
  renderChecks("removed", "cyan");
  if (result.summary.improved + result.summary.regressed + result.summary.added + result.summary.removed === 0) {
    lines.push(paint("  No check status changes.", "dim"));
  }
  lines.push(paint(`  ${result.summary.unchanged} unchanged check(s).`, "dim"));
  lines.push("");
  return lines.join("\n");
}

export function formatMarkdownCompare(result: CompareReport): string {
  const lines: string[] = [];
  const target = result.after.host ?? result.after.url ?? result.before.host ?? "report";
  lines.push(`# ShopGrade comparison: ${target}`);
  lines.push("");
  lines.push(`**Before:** ${result.before.overall}/100 (Grade ${result.before.grade}) · ${result.before.auditedAt}`);
  lines.push(`**After:** ${result.after.overall}/100 (Grade ${result.after.grade}) · ${result.after.auditedAt}`);
  lines.push(`**Overall change:** ${result.overall.before} → ${result.overall.after} (${signed(result.overall.delta)}) — ${result.overall.change}`);
  lines.push("");
  lines.push("## Category changes");
  lines.push("");
  lines.push("| Category | Before | After | Delta | Change |");
  lines.push("| --- | ---: | ---: | ---: | --- |");
  for (const category of result.categories) {
    lines.push(
      `| ${category.label} | ${formatScore(category.before)} | ${formatScore(category.after)} | ${category.delta === null ? "n/a" : signed(category.delta)} | ${category.change} |`,
    );
  }
  const section = (title: string, entries: CheckChange[], describe: (entry: CheckChange) => string): void => {
    if (entries.length === 0) return;
    lines.push("");
    lines.push(`## ${title} (${entries.length})`);
    lines.push("");
    for (const entry of entries) {
      lines.push(`- **${describe(entry)}** ${entry.title} (\`${entry.id}\`, ${entry.category}, ${entry.impact} impact)`);
    }
  };
  section("Improved checks", result.checks.improved, (entry) => `${entry.before?.toUpperCase()} → ${entry.after?.toUpperCase()}`);
  section("Regressed checks", result.checks.regressed, (entry) => `${entry.before?.toUpperCase()} → ${entry.after?.toUpperCase()}`);
  section("Added checks", result.checks.added, (entry) => `NEW ${entry.after?.toUpperCase()}`);
  section("Removed checks", result.checks.removed, (entry) => `REMOVED (was ${entry.before?.toUpperCase()})`);
  lines.push("");
  lines.push(`${result.summary.unchanged} unchanged check(s).`);
  return `${lines.join("\n")}\n`;
}

export interface CompareGateResult {
  ok: boolean;
  reasons: string[];
}

export function evaluateCompareGates(
  result: CompareReport,
  gates: { failOnRegression: boolean; minScore: number | null },
): CompareGateResult {
  const reasons: string[] = [];
  if (gates.minScore !== null && result.after.overall < gates.minScore) {
    reasons.push(`after overall score ${result.after.overall} is below --min-score ${gates.minScore}`);
  }
  if (gates.failOnRegression) {
    if (result.overall.delta < 0) {
      reasons.push(
        `overall score regressed from ${result.before.overall} to ${result.after.overall} (${signed(result.overall.delta)})`,
      );
    }
    for (const category of result.categories) {
      if (category.change === "regressed" && category.delta !== null) {
        reasons.push(
          `${category.label} score regressed from ${formatScore(category.before)} to ${formatScore(category.after)} (${signed(category.delta)})`,
        );
      }
    }
    if (result.checks.regressed.length > 0) {
      reasons.push(
        `${result.checks.regressed.length} ${result.checks.regressed.length === 1 ? "check" : "checks"} regressed: ${result.checks.regressed
          .map((entry) => `${entry.title} (${entry.before?.toUpperCase()} → ${entry.after?.toUpperCase()})`)
          .join("; ")}`,
      );
    }
  }
  return { ok: reasons.length === 0, reasons };
}

export function compareOptionsFromCommand(options: CompareCommandOptions): {
  failOnRegression: boolean;
  minScore: number | null;
} {
  return { failOnRegression: options.failOnRegression, minScore: options.minScore };
}
