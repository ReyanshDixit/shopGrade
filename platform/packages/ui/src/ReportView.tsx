import type { ReactNode } from "react";
import {
  CATEGORY_LABELS,
  sortChecksForAction,
  type AuditCheckResult,
  type AuditReport,
  type CheckStatus,
} from "@shopgrade/core";
import { Badge, GradePill } from "./Badge";
import { CategoryBars } from "./CategoryBars";
import { CheckCard } from "./CheckCard";
import { Callout } from "./Feedback";
import { ScoreRing } from "./ScoreRing";
import { IconAlert, IconCheck, IconClock, IconGlobe, IconMinus, IconSpark, IconX } from "./icons";
import { cn, formatAuditDate, formatMetricBytes, formatMetricMs, formatPercent } from "./cn";

export interface ReportViewProps {
  report: AuditReport;
  brandName?: string;
  showBranding?: boolean;
  actions?: ReactNode;
  aiReviewSlot?: ReactNode;
  className?: string;
}

const MODE_LABELS: Record<AuditReport["mode"], string> = {
  live: "Live browser run",
  snapshot: "HTML snapshot",
  extension: "Browser extension",
  cli: "CLI run",
  web: "Web app",
};

function verdictText(report: AuditReport): string {
  const { grade, overall, confidence } = report.score;
  const base =
    grade === "A"
      ? "Storefront fundamentals are strong. Keep watching field metrics after each app or theme change."
      : grade === "B"
        ? "A solid storefront with a short list of fixes that should lift conversion and search visibility."
        : grade === "C"
          ? "Workable foundation, but several issues are costing speed, discoverability or trust."
          : grade === "D"
            ? "Multiple high-impact issues are holding this storefront back. Start with the critical findings."
            : "The storefront needs focused remediation before scaling traffic or ad spend.";
  const evidence = `Overall ${overall}/100 with ${formatPercent(confidence)} evidence confidence.`;
  const skipped = report.summary.skipped;
  return skipped > 0 ? `${base} ${evidence} ${skipped} check${skipped === 1 ? "" : "s"} skipped for missing data.` : `${base} ${evidence}`;
}

function IconForStatus({ status }: { status: CheckStatus }) {
  if (status === "pass") return <IconCheck />;
  if (status === "warn") return <IconAlert />;
  if (status === "fail") return <IconX />;
  return <IconMinus />;
}

function CompactChecks({ checks, tone }: { checks: readonly AuditCheckResult[]; tone: "pass" | "skip" }) {
  return (
    <div className="sg-compact">
      {checks.map((check) => (
        <div className="sg-compact__row" key={check.id}>
          <span className="sg-compact__icon" data-status={tone} aria-hidden="true">
            <IconForStatus status={tone} />
          </span>
          <span className="sg-compact__title">{check.title}</span>
          <span className="sg-compact__text">{check.summary}</span>
        </div>
      ))}
    </div>
  );
}

function Overview({ report }: { report: AuditReport }) {
  const { score, metrics } = report;
  const kpis: Array<{ label: string; value: string; sub?: string }> = [
    {
      label: "LCP",
      value: metrics.lcpMs === null ? "n/a" : formatMetricMs(metrics.lcpMs),
      sub: metrics.lcpMs === null ? "needs live run" : "good ≤ 2.5 s",
    },
    {
      label: "CLS",
      value: metrics.cls === null ? "n/a" : metrics.cls.toFixed(3),
      sub: metrics.cls === null ? "needs live run" : "good ≤ 0.10",
    },
    {
      label: "TBT",
      value: metrics.tbtMs === null ? "n/a" : formatMetricMs(metrics.tbtMs),
      sub: metrics.tbtMs === null ? "needs live run" : "good ≤ 200 ms",
    },
    {
      label: "Transfer",
      value: formatMetricBytes(metrics.transferBytes),
      sub: metrics.requestCount === null ? "resource timing unavailable" : `${metrics.requestCount} requests`,
    },
    { label: "HTML size", value: formatMetricBytes(metrics.htmlBytes), sub: "raw document" },
    {
      label: "Alt coverage",
      value: metrics.imageCount === 0 ? "n/a" : `${metrics.imageCount - metrics.imagesMissingAlt}/${metrics.imageCount}`,
      sub: metrics.imagesMissingAlt === 0 ? "all content images labelled" : `${metrics.imagesMissingAlt} missing alt`,
    },
    {
      label: "Apps",
      value: String(metrics.appCount),
      sub: metrics.appCount <= 8 ? "within budget (≤ 8)" : "above the 8-app budget",
    },
    {
      label: "Trackers",
      value: String(metrics.trackerCount),
      sub: metrics.trackerCount <= 2 ? "within budget (≤ 2)" : "above the 2-tracker budget",
    },
  ];
  return (
    <section className="sg-overview" aria-label="Score overview">
      <div className="sg-overview__score">
        <ScoreRing score={score.overall} />
        <div className="sg-overview__verdict">
          <div className="sg-overview__grade">
            <GradePill grade={score.grade} />
            <span>Grade {score.grade}</span>
          </div>
          <p>{verdictText(report)}</p>
          <div className="sg-row">
            <Badge tone="brand">
              <IconCheck aria-hidden="true" /> {report.summary.passed} passed
            </Badge>
            <Badge tone="warn">
              <IconAlert aria-hidden="true" /> {report.summary.warnings} to improve
            </Badge>
            <Badge tone="fail">
              <IconX aria-hidden="true" /> {report.summary.failed} failed
            </Badge>
            <Badge tone="skip">{report.summary.skipped} skipped</Badge>
          </div>
        </div>
      </div>
      <div className="sg-stack">
        <CategoryBars categories={score.categories} />
        <div className="sg-kpis">
          {kpis.map((kpi) => (
            <div className="sg-kpi" key={kpi.label}>
              <span className="sg-kpi__label">{kpi.label}</span>
              <span className="sg-kpi__value">{kpi.value}</span>
              {kpi.sub ? <span className="sg-kpi__sub">{kpi.sub}</span> : null}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function DetectionSection({ report }: { report: AuditReport }) {
  const { detection } = report;
  const strong = detection.strongSignals;
  return (
    <section className="sg-section" aria-label="Platform and privacy signals">
      <div className="sg-section__head">
        <div>
          <h2 className="sg-section__title">Platform &amp; privacy signals</h2>
          <p className="sg-section__desc">What the page source reveals about the storefront stack and tracking setup.</p>
        </div>
      </div>
      <div className="sg-detect">
        <div className="sg-detect__block">
          <p className="sg-detect__label">Platform</p>
          <div className="sg-chips">
            {detection.detected ? (
              <span className="sg-chip" data-tone="lime">
                Shopify · {formatPercent(detection.confidence)} confidence
              </span>
            ) : (
              <span className="sg-chip">Shopify not detected</span>
            )}
            {detection.theme.name ? (
              <span className="sg-chip" data-tone="outline">
                Theme: {detection.theme.name}
                {detection.theme.role ? ` (${detection.theme.role})` : ""}
              </span>
            ) : null}
          </div>
        </div>
        <div className="sg-detect__block">
          <p className="sg-detect__label">Strong signals</p>
          <div className="sg-chips">
            {strong.length === 0 ? (
              <span className="sg-chip sg-chip--muted">No strong signal</span>
            ) : (
              strong.slice(0, 8).map((signal) => (
                <span className="sg-chip" data-tone="moss" key={signal}>
                  {signal}
                </span>
              ))
            )}
            {detection.weakSignals.length > 0 ? (
              <span className="sg-chip sg-chip--muted">+{detection.weakSignals.length} supporting</span>
            ) : null}
          </div>
        </div>
        <div className="sg-detect__block">
          <p className="sg-detect__label">Detected apps ({detection.apps.length})</p>
          <div className="sg-chips">
            {detection.apps.length === 0 ? (
              <span className="sg-chip sg-chip--muted">None detected</span>
            ) : (
              detection.apps.map((app) => (
                <span className="sg-chip" key={app.id}>
                  {app.name}
                </span>
              ))
            )}
          </div>
        </div>
        <div className="sg-detect__block">
          <p className="sg-detect__label">Trackers ({detection.trackers.length})</p>
          <div className="sg-chips">
            {detection.trackers.length === 0 ? (
              <span className="sg-chip sg-chip--muted">None detected</span>
            ) : (
              detection.trackers.map((tracker) => (
                <span className="sg-chip" key={tracker.id}>
                  {tracker.name}
                </span>
              ))
            )}
          </div>
        </div>
        <div className="sg-detect__block">
          <p className="sg-detect__label">Consent</p>
          <div className="sg-chips">
            {detection.consentSignals.length === 0 ? (
              <span className="sg-chip sg-chip--muted">No consent signal found</span>
            ) : (
              detection.consentSignals.map((signal) => (
                <span className="sg-chip" data-tone="moss" key={signal}>
                  {signal}
                </span>
              ))
            )}
          </div>
        </div>
        <div className="sg-detect__block">
          <p className="sg-detect__label">Assets &amp; pixels</p>
          <div className="sg-chips">
            <span className="sg-chip" data-tone="outline">
              {detection.shopifySections} Shopify sections
            </span>
            <span className="sg-chip" data-tone="outline">
              {detection.shopifyCdnAssets} CDN assets
            </span>
            <span className="sg-chip" data-tone="outline">
              {detection.trackingPixelCount} tracking pixels
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function MetricsSection({ report }: { report: AuditReport }) {
  const { metrics } = report;
  const rows: Array<[string, string]> = [
    ["Largest Contentful Paint", formatMetricMs(metrics.lcpMs)],
    ["Cumulative Layout Shift", metrics.cls === null ? "n/a" : metrics.cls.toFixed(3)],
    ["Total Blocking Time", formatMetricMs(metrics.tbtMs)],
    ["Time to First Byte", formatMetricMs(metrics.ttfbMs)],
    ["Transfer weight", formatMetricBytes(metrics.transferBytes)],
    ["Requests observed", metrics.requestCount === null ? "n/a" : String(metrics.requestCount)],
    ["HTML document", formatMetricBytes(metrics.htmlBytes)],
    ["Title length", `${metrics.titleLength} chars`],
    ["Meta description length", `${metrics.metaDescriptionLength} chars`],
    ["H1 headings", String(metrics.h1Count)],
    ["Content images", `${metrics.imageCount} (${metrics.imagesMissingAlt} missing alt)`],
    ["Scripts", `${metrics.scriptCount} (${metrics.blockingScriptCount} blocking, ${metrics.thirdPartyScriptCount} third-party)`],
    ["Stylesheets", String(metrics.stylesheetCount)],
    ["Product schema", metrics.productSchemaPresent ? "present" : "not found"],
  ];
  return (
    <section className="sg-section" aria-label="Audit metrics">
      <div className="sg-section__head">
        <div>
          <h2 className="sg-section__title">Raw metrics</h2>
          <p className="sg-section__desc">Numbers behind the score. Skipped checks mean the data was not available in this mode.</p>
        </div>
      </div>
      <dl className="sg-metrics">
        {rows.map(([label, value]) => (
          <div className="sg-metric" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function AiReviewSection({ report, slot }: { report: AuditReport; slot?: ReactNode }) {
  const review = report.aiReview;
  if (!review && !slot) return null;
  return (
    <section className="sg-ai" aria-label="AI review">
      <div className="sg-ai__head">
        <h2 className="sg-ai__title">
          <IconSpark aria-hidden="true" /> AI-assisted review
        </h2>
        <span className="sg-ai__meta">
          {review
            ? `${review.provider} · ${review.model} · ${review.generatedAt ? formatAuditDate(review.generatedAt) : ""}`
            : "Optional · opt-in payload only"}
        </span>
      </div>
      {review ? (
        <p className="sg-ai__text">{review.text}</p>
      ) : (
        <p className="sg-ai__meta">
          AI review sends only the non-PII findings above (never HTML, page copy or shopper data) to the endpoint you configure.
          It is generated on request with explicit consent.
        </p>
      )}
      {slot}
    </section>
  );
}

export function ReportView({
  report,
  brandName = "ShopGrade",
  showBranding = true,
  actions,
  aiReviewSlot,
  className,
}: ReportViewProps) {
  const sorted = sortChecksForAction(report.checks);
  const actionable = sorted.filter((check) => check.status === "fail" || check.status === "warn");
  const passed = report.checks.filter((check) => check.status === "pass");
  const skipped = report.checks.filter((check) => check.status === "skip");
  const heading = report.host ?? report.url ?? "HTML snapshot";
  return (
    <div className={cn("sg-scope sg-report", className)}>
      <header className="sg-report__head">
        <div>
          <p className="sg-report__eyebrow">
            <IconGlobe aria-hidden="true" /> Storefront audit · {MODE_LABELS[report.mode]}
          </p>
          <h1 className="sg-report__title">{heading}</h1>
          <p className="sg-report__meta">
            {report.url ? <span>{report.url}</span> : <span>Raw HTML snapshot</span>}
            <span>
              Audited <strong>{formatAuditDate(report.auditedAt)}</strong>
            </span>
            <span>
              Engine <strong>{report.engineVersion}</strong>
            </span>
            <span>
              Report <strong>{report.id}</strong>
            </span>
          </p>
        </div>
        {actions ? <div className="sg-report__actions">{actions}</div> : null}
      </header>

      <Overview report={report} />

      {report.summary.criticalFindings.length > 0 ? (
        <Callout tone="danger" title={`${report.summary.criticalFindings.length} critical finding${report.summary.criticalFindings.length === 1 ? "" : "s"} to fix first`}>
          <ul style={{ margin: "4px 0 0", paddingLeft: "18px" }}>
            {report.summary.criticalFindings.map((finding) => (
              <li key={finding}>{finding}</li>
            ))}
          </ul>
        </Callout>
      ) : null}

      <section className="sg-section" aria-label="Prioritized fixes">
        <div className="sg-section__head">
          <div>
            <h2 className="sg-section__title">Prioritized fixes</h2>
            <p className="sg-section__desc">
              Ordered by status, impact and weight. Expand any row for the evidence and a concrete fix.
            </p>
          </div>
          <span className="sg-section__count">
            {actionable.length} of {report.checks.length} checks need attention
          </span>
        </div>
        {actionable.length === 0 ? (
          <Callout tone="success" title="No failed or warning checks">
            Every evaluated check passed in this run. Re-run after theme or app changes to catch regressions.
          </Callout>
        ) : (
          <div className="sg-check-list">
            {actionable.map((check) => (
              <div key={check.id}>
                <CheckCard check={check} />
              </div>
            ))}
          </div>
        )}
      </section>

      {passed.length > 0 ? (
        <section className="sg-section" aria-label="Passed checks">
          <div className="sg-section__head">
            <div>
              <h2 className="sg-section__title">Passed checks</h2>
              <p className="sg-section__desc">Signals already in good shape.</p>
            </div>
            <span className="sg-section__count">{passed.length} passed</span>
          </div>
          <CompactChecks checks={passed} tone="pass" />
        </section>
      ) : null}

      {skipped.length > 0 ? (
        <section className="sg-section" aria-label="Skipped checks">
          <div className="sg-section__head">
            <div>
              <h2 className="sg-section__title">Skipped checks</h2>
              <p className="sg-section__desc">
                These checks were left out of the score (not penalized) because the data was not available. Run the extension or a
                live probe for field metrics.
              </p>
            </div>
            <span className="sg-section__count">{skipped.length} skipped</span>
          </div>
          <CompactChecks checks={skipped} tone="skip" />
        </section>
      ) : null}

      <DetectionSection report={report} />
      <MetricsSection report={report} />
      <AiReviewSection report={report} slot={aiReviewSlot} />

      <footer className="sg-report__foot">
        <span>
          {showBranding ? (
            <>
              Generated by <strong>{brandName}</strong> · engine {report.engineVersion} · schema v{report.schemaVersion}
            </>
          ) : (
            <>Prepared for {brandName} by ShopGrade · engine {report.engineVersion}</>
          )}
        </span>
        <span>
          <IconClock aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: "4px" }} />
          Score reflects the captured page at audit time. No shopper data is stored.
        </span>
      </footer>
    </div>
  );
}

export function CategoryLabel({ category }: { category: AuditCheckResult["category"] }) {
  return <>{CATEGORY_LABELS[category]}</>;
}

export function ReportSkeleton() {
  return (
    <div className="sg-scope sg-report" aria-hidden="true">
      <div className="sg-card" style={{ height: 120 }} />
      <div className="sg-card" style={{ height: 320 }} />
    </div>
  );
}
