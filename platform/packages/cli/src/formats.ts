import type { AuditCheckResult, AuditReport, CheckImpact } from "@shopgrade/core";
import { CATEGORY_LABELS, ENGINE_VERSION } from "@shopgrade/core";

export interface SarifReportEntry {
  report: AuditReport;
  /** Optional label used in pointer locations for multi-page crawls. */
  label?: string;
}

const SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json";
const SARIF_LEVEL: Record<string, "error" | "warning" | "note" | "none"> = {
  fail: "error",
  warn: "warning",
  skip: "none",
  pass: "none",
};

function sarifRule(check: AuditCheckResult): Record<string, unknown> {
  return {
    id: check.id,
    name: check.title,
    shortDescription: { text: check.title },
    fullDescription: { text: check.summary },
    help: {
      text: check.recommendation ? `${check.summary}\n\nFix: ${check.recommendation}` : check.summary,
    },
    defaultConfiguration: {
      level: check.status === "fail" ? "error" : check.status === "warn" ? "warning" : "note",
    },
    properties: {
      category: check.category,
      categoryLabel: CATEGORY_LABELS[check.category] ?? check.category,
      impact: check.impact,
      weight: check.weight,
      tags: [check.category, check.impact],
    },
  };
}

function sarifLocation(report: AuditReport, label?: string): Record<string, unknown> {
  const uri = report.url ?? label ?? report.host ?? "snapshot.html";
  return {
    physicalLocation: {
      artifactLocation: {
        uri,
      },
    },
  };
}

/**
 * Renders one or more audit reports as a single SARIF 2.1.0 log. Failed checks
 * become `error` results and warnings become `warning` results; passed and
 * skipped checks are represented as rules only so code scanning stays focused.
 */
export function renderSarif(entries: SarifReportEntry[]): string {
  const ruleIndex = new Map<string, number>();
  const rules: Array<Record<string, unknown>> = [];
  const results: Array<Record<string, unknown>> = [];
  for (const entry of entries) {
    const { report, label } = entry;
    const location = sarifLocation(report, label);
    for (const check of report.checks) {
      if (!ruleIndex.has(check.id)) {
        ruleIndex.set(check.id, rules.length);
        rules.push(sarifRule(check));
      }
      if (check.status !== "fail" && check.status !== "warn") continue;
      const messageParts = [check.summary];
      if (check.recommendation) messageParts.push(`Fix: ${check.recommendation}`);
      const evidence = check.evidence.slice(0, 3).map((item) => `${item.label}: ${item.value}`);
      if (evidence.length > 0) messageParts.push(`Evidence: ${evidence.join("; ")}`);
      results.push({
        ruleId: check.id,
        ruleIndex: ruleIndex.get(check.id),
        level: SARIF_LEVEL[check.status] ?? "warning",
        message: { text: messageParts.join("\n") },
        locations: [location],
        partialFingerprints: {
          "shopgrade/v1": `${check.id}:${report.url ?? report.host ?? "snapshot"}`,
        },
        properties: {
          category: check.category,
          status: check.status,
          impact: check.impact,
          score: check.score,
          recommendation: check.recommendation,
        },
      });
    }
  }
  const first = entries[0]?.report;
  const log = {
    $schema: SARIF_SCHEMA,
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "ShopGrade",
            informationUri: "https://shopgrade.dev",
            version: ENGINE_VERSION,
            rules,
          },
        },
        results,
        invocations: [
          {
            executionSuccessful: true,
            ...(first ? { endTimeUtc: first.auditedAt } : {}),
          },
        ],
        properties: {
          reportCount: entries.length,
          overallScore: first?.score.overall ?? null,
          grade: first?.score.grade ?? null,
        },
      },
    ],
  };
  return `${JSON.stringify(log, null, 2)}\n`;
}

function stripInvalidXmlChars(value: string): string {
  // XML 1.0 forbids most C0 control characters (keep tab, LF, CR).
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
}

function escapeXmlText(value: string): string {
  return stripInvalidXmlChars(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeXmlAttr(value: string): string {
  return escapeXmlText(value)
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/\r/g, "&#13;")
    .replace(/\n/g, "&#10;");
}

const IMPACT_LABEL: Record<CheckImpact, string> = {
  critical: "critical",
  high: "high",
  medium: "medium",
  low: "low",
};

function junitCheckDetails(check: AuditCheckResult): string {
  const lines: string[] = [check.summary];
  if (check.evidence.length > 0) {
    lines.push("");
    lines.push("Evidence:");
    for (const item of check.evidence) lines.push(`- ${item.label}: ${item.value}`);
  }
  if (check.recommendation) {
    lines.push("");
    lines.push(`Fix: ${check.recommendation}`);
  }
  return lines.join("\n");
}

/**
 * Renders audit reports as JUnit XML. Every check is a testcase: failed checks
 * emit `<failure>`, warnings emit `<system-out>`, and skipped checks emit
 * `<skipped>`. Warnings do not fail the JUnit suite.
 */
export function renderJunit(entries: SarifReportEntry[]): string {
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  const totalTests = entries.reduce((sum, entry) => sum + entry.report.checks.length, 0);
  const totalFailures = entries.reduce(
    (sum, entry) => sum + entry.report.checks.filter((check) => check.status === "fail").length,
    0,
  );
  const totalSkipped = entries.reduce(
    (sum, entry) => sum + entry.report.checks.filter((check) => check.status === "skip").length,
    0,
  );
  lines.push(
    `<testsuites name="ShopGrade" tests="${totalTests}" failures="${totalFailures}" errors="0" skipped="${totalSkipped}">`,
  );
  const multiple = entries.length > 1;
  for (const { report, label } of entries) {
    const suiteName = label ?? report.url ?? report.host ?? "HTML snapshot";
    const suiteFailures = report.checks.filter((check) => check.status === "fail").length;
    const suiteWarnings = report.checks.filter((check) => check.status === "warn").length;
    const suiteSkipped = report.checks.filter((check) => check.status === "skip").length;
    const timeSeconds = Math.max(0, report.durationMs) / 1000;
    lines.push(
      `  <testsuite name="${escapeXmlAttr(suiteName)}" tests="${report.checks.length}" failures="${suiteFailures}" errors="0" skipped="${suiteSkipped}" timestamp="${escapeXmlAttr(report.auditedAt)}" time="${timeSeconds.toFixed(3)}">`,
    );
    lines.push(
      `    <properties><property name="overallScore" value="${report.score.overall}"/><property name="grade" value="${escapeXmlAttr(report.score.grade)}"/><property name="confidence" value="${report.score.confidence}"/><property name="warnings" value="${suiteWarnings}"/></properties>`,
    );
    for (const check of report.checks) {
      const classname = `ShopGrade.${check.category}`;
      const name = multiple ? `${suiteName} :: ${check.id} ${check.title}` : `${check.id} ${check.title}`;
      const open = `    <testcase classname="${escapeXmlAttr(classname)}" name="${escapeXmlAttr(name)}" time="0"`;
      if (check.status === "fail") {
        lines.push(`${open}>`);
        lines.push(
          `      <failure message="${escapeXmlAttr(check.summary)}" type="${escapeXmlAttr(IMPACT_LABEL[check.impact])}">${escapeXmlText(junitCheckDetails(check))}</failure>`,
        );
        lines.push("    </testcase>");
      } else if (check.status === "skip") {
        lines.push(`${open}>`);
        lines.push(`      <skipped message="${escapeXmlAttr(check.summary)}"/>`);
        lines.push("    </testcase>");
      } else if (check.status === "warn") {
        lines.push(`${open}>`);
        lines.push(`      <system-out>${escapeXmlText(`WARNING (${IMPACT_LABEL[check.impact]}): ${junitCheckDetails(check)}`)}</system-out>`);
        lines.push("    </testcase>");
      } else {
        lines.push(`${open}/>`);
      }
    }
    lines.push("  </testsuite>");
  }
  lines.push("</testsuites>");
  return `${lines.join("\n")}\n`;
}
