import type { AuditCheckResult, CheckStatus } from "@shopgrade/core";
import { ImpactBadge, StatusBadge } from "./Badge";
import { IconAlert, IconCheck, IconChevron, IconMinus, IconX } from "./icons";

export interface CheckCardProps {
  check: AuditCheckResult;
  defaultOpen?: boolean;
  showCategory?: boolean;
}

function StatusIcon({ status }: { status: CheckStatus }) {
  if (status === "pass") return <IconCheck />;
  if (status === "warn") return <IconAlert />;
  if (status === "fail") return <IconX />;
  return <IconMinus />;
}

export function CheckCard({ check, defaultOpen, showCategory = false }: CheckCardProps) {
  const open = defaultOpen === undefined ? check.status === "fail" : defaultOpen;
  return (
    <details className="sg-check" open={open || undefined}>
      <summary className="sg-check__summary">
        <span className="sg-check__icon" data-status={check.status} aria-hidden="true">
          <StatusIcon status={check.status} />
        </span>
        <span className="sg-check__main">
          <span className="sg-check__title-row">
            <span className="sg-check__title">{check.title}</span>
            {showCategory ? <span className="sg-badge sg-badge--skip">{check.category}</span> : null}
            {check.impact === "critical" || check.impact === "high" ? (
              <span className="sg-badge sg-badge--brand">{check.impact}</span>
            ) : null}
          </span>
          <span className="sg-check__teaser">{check.summary}</span>
        </span>
        <span className="sg-check__aside">
          <span className="sg-check__score">
            {check.score === null ? "n/a" : check.score}
            {check.score === null ? null : <span>/100</span>}
          </span>
          <span className="sg-check__chevron" aria-hidden="true">
            <IconChevron />
          </span>
        </span>
      </summary>
      <div className="sg-check__body">
        <div className="sg-row">
          <StatusBadge status={check.status} />
          <ImpactBadge impact={check.impact} />
        </div>
        <p className="sg-check__summary-text">{check.summary}</p>
        {check.evidence.length > 0 ? (
          <dl className="sg-evidence">
            {check.evidence.map((item, index) => (
              <div className="sg-evidence__item" key={`${item.label}-${index}`}>
                <dt className="sg-evidence__label">{item.label}</dt>
                <dd className="sg-evidence__value">{item.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {check.recommendation ? (
          <p className="sg-check__rec">
            <strong>Fix:</strong>
            <span>{check.recommendation}</span>
          </p>
        ) : null}
      </div>
    </details>
  );
}
