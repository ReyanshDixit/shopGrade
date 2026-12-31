import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  compareReports,
  type ChangeDirection,
  type CheckChange,
  type CompareReport,
  type Grade,
} from "@shopgrade/core";
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Field,
  GradePill,
  ImpactBadge,
  Logo,
  SelectInput,
  Spinner,
  StatusBadge,
  buttonClassName,
  formatAuditDate,
} from "@shopgrade/ui";
import { SiteFooter } from "../components/SiteFooter";
import { navigate, reportPath } from "../lib/router";
import { getLocalAudit, listLocalAudits, type LocalAuditSummary } from "../lib/storage";

interface ComparePageProps {
  query: URLSearchParams;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

function auditLabel(item: LocalAuditSummary): string {
  const target = item.host ?? item.url ?? "HTML snapshot";
  return `${target} · ${item.overall}/100 (${item.grade}) · ${formatAuditDate(item.auditedAt)}`;
}

function signed(value: number | null): string {
  if (value === null) return "n/a";
  return value > 0 ? `+${value}` : String(value);
}

function directionTone(change: ChangeDirection): "pass" | "fail" | "brand" | "neutral" | "skip" {
  if (change === "improved") return "pass";
  if (change === "regressed") return "fail";
  if (change === "added" || change === "removed") return "brand";
  return "neutral";
}

function directionLabel(change: ChangeDirection): string {
  return change[0]!.toUpperCase() + change.slice(1);
}

function scoreOrDash(value: number | null): string {
  return value === null ? "—" : String(value);
}

function CheckChangeRow({ entry }: { entry: CheckChange }): ReactNode {
  return (
    <li className="web-compare-check">
      <div className="web-compare-check__main">
        <strong>{entry.title}</strong>
        <span className="web-compare-check__meta">
          <code>{entry.id}</code> · {entry.category}
        </span>
      </div>
      <div className="web-compare-check__badges">
        {entry.before ? (
          <StatusBadge status={entry.before} />
        ) : (
          <Badge tone="brand">New</Badge>
        )}
        <span aria-hidden="true" className="web-compare-arrow">
          →
        </span>
        {entry.after ? (
          <StatusBadge status={entry.after} />
        ) : (
          <Badge tone="skip">Removed</Badge>
        )}
        <ImpactBadge impact={entry.impact} />
      </div>
    </li>
  );
}

function CheckSection({
  title,
  description,
  entries,
  emptyText,
}: {
  title: string;
  description: string;
  entries: CheckChange[];
  emptyText: string;
}): ReactNode {
  return (
    <Card title={title} description={description}>
      {entries.length === 0 ? (
        <p className="web-compare-empty">{emptyText}</p>
      ) : (
        <ul className="web-compare-list">
          {entries.map((entry) => (
            <CheckChangeRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ComparePage({ query }: ComparePageProps): ReactNode {
  const queryBefore = query.get("before") ?? "";
  const queryAfter = query.get("after") ?? "";
  const queryKey = `${queryBefore}::${queryAfter}`;

  const [audits, setAudits] = useState<LocalAuditSummary[]>([]);
  const [loadingAudits, setLoadingAudits] = useState(true);
  const [auditsError, setAuditsError] = useState<string | null>(null);
  const [beforeId, setBeforeId] = useState(queryBefore);
  const [afterId, setAfterId] = useState(queryAfter);
  const [comparison, setComparison] = useState<CompareReport | null>(null);
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Compare audits · ShopGrade";
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadAudits(): Promise<void> {
      setLoadingAudits(true);
      setAuditsError(null);
      try {
        const rows = await listLocalAudits();
        if (cancelled) return;
        setAudits(rows);
        const fallbackBefore = rows.length >= 2 ? rows[1]!.id : "";
        const fallbackAfter = rows.length >= 1 ? rows[0]!.id : "";
        const nextBefore = queryBefore && rows.some((row) => row.id === queryBefore) ? queryBefore : fallbackBefore;
        const nextAfter = queryAfter && rows.some((row) => row.id === queryAfter) ? queryAfter : fallbackAfter;
        setBeforeId(nextBefore);
        setAfterId(nextAfter);
        if (nextBefore && nextAfter && (queryBefore !== nextBefore || queryAfter !== nextAfter)) {
          const params = new URLSearchParams({ before: nextBefore, after: nextAfter });
          navigate(`/compare?${params.toString()}`, { replace: true });
        }
      } catch (cause) {
        if (!cancelled) setAuditsError(errorMessage(cause, "Local audit history could not be loaded."));
      } finally {
        if (!cancelled) setLoadingAudits(false);
      }
    }
    void loadAudits();
    return () => {
      cancelled = true;
    };
    // Only reload the list when the URL query ids change via browser history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey]);

  useEffect(() => {
    let cancelled = false;
    async function run(): Promise<void> {
      if (!beforeId || !afterId) {
        setComparison(null);
        setCompareError(null);
        setComparing(false);
        return;
      }
      if (beforeId === afterId) {
        setComparison(null);
        setCompareError("Pick two different audits to compare.");
        setComparing(false);
        return;
      }
      setComparing(true);
      setCompareError(null);
      try {
        const [beforeRecord, afterRecord] = await Promise.all([getLocalAudit(beforeId), getLocalAudit(afterId)]);
        if (cancelled) return;
        if (!beforeRecord || !afterRecord) {
          setComparison(null);
          setCompareError("One of the selected audits is no longer in local history. Pick another report.");
          return;
        }
        setComparison(compareReports(beforeRecord.report, afterRecord.report));
      } catch (cause) {
        if (!cancelled) {
          setComparison(null);
          setCompareError(errorMessage(cause, "The audits could not be compared."));
        }
      } finally {
        if (!cancelled) setComparing(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [afterId, beforeId]);

  const updateSelection = useCallback((nextBefore: string, nextAfter: string) => {
    setBeforeId(nextBefore);
    setAfterId(nextAfter);
    const params = new URLSearchParams();
    if (nextBefore) params.set("before", nextBefore);
    if (nextAfter) params.set("after", nextAfter);
    const search = params.toString();
    navigate(`/compare${search ? `?${search}` : ""}`, { replace: true });
  }, []);

  const handleSwap = useCallback(() => {
    updateSelection(afterId, beforeId);
  }, [afterId, beforeId, updateSelection]);

  const summaryBadges = useMemo(() => {
    if (!comparison) return [];
    return [
      { label: "Improved", value: comparison.summary.improved, tone: "pass" as const },
      { label: "Regressed", value: comparison.summary.regressed, tone: "fail" as const },
      { label: "Added", value: comparison.summary.added, tone: "brand" as const },
      { label: "Removed", value: comparison.summary.removed, tone: "neutral" as const },
      { label: "Unchanged", value: comparison.summary.unchanged, tone: "neutral" as const },
    ];
  }, [comparison]);

  return (
    <div className="sg-scope web-page web-compare-page">
      <header className="web-appbar">
        <div className="web-appbar__inner">
          <a href="/" className="web-nav__brand" aria-label="ShopGrade home">
            <Logo />
          </a>
          <div className="web-appbar__right">
            <Badge tone="lime" dot>
              Local comparison
            </Badge>
            <a className={buttonClassName({ variant: "ghost", size: "sm" })} href="/app">
              Back to workspace
            </a>
          </div>
        </div>
      </header>

      <main className="web-container web-compare">
        <div className="web-app__intro">
          <div>
            <span className="web-eyebrow">Compare audits</span>
            <h1>See what changed between two audits</h1>
            <p>
              Pick two reports from local history to compare overall and category scores plus every check status. Comparisons run
              entirely in this browser; nothing is uploaded.
            </p>
          </div>
          <div className="web-app__intro-badges">
            <Badge tone="neutral">{audits.length} local {audits.length === 1 ? "report" : "reports"}</Badge>
          </div>
        </div>

        <Card
          title="Choose reports"
          description="The before report is the baseline; the after report is measured against it."
          actions={
            <Button variant="secondary" size="sm" disabled={!beforeId || !afterId || beforeId === afterId} onClick={handleSwap}>
              Swap before / after
            </Button>
          }
        >
          {loadingAudits ? (
            <Spinner label="Loading local history" />
          ) : auditsError ? (
            <Callout tone="danger" title="History unavailable">
              {auditsError}
            </Callout>
          ) : audits.length < 2 ? (
            <EmptyState
              title="Run two audits to compare"
              text="Comparisons use saved local reports. Run the sample storefront or audit a snapshot twice, then come back to see what improved or regressed."
              action={
                <a className={buttonClassName({ variant: "primary", size: "sm" })} href="/app">
                  Open audit workspace
                </a>
              }
            />
          ) : (
            <div className="web-compare-selectors">
              <Field label="Before baseline" htmlFor="compare-before">
                <SelectInput
                  id="compare-before"
                  value={beforeId}
                  onChange={(event) => updateSelection(event.target.value, afterId)}
                >
                  {audits.map((item) => (
                    <option key={item.id} value={item.id}>
                      {auditLabel(item)}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label="After report" htmlFor="compare-after">
                <SelectInput
                  id="compare-after"
                  value={afterId}
                  onChange={(event) => updateSelection(beforeId, event.target.value)}
                >
                  {audits.map((item) => (
                    <option key={item.id} value={item.id}>
                      {auditLabel(item)}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            </div>
          )}
        </Card>

        {comparing ? (
          <Card>
            <Spinner label="Comparing reports" />
          </Card>
        ) : compareError ? (
          <Callout tone="warn" title="Comparison unavailable">
            {compareError}
          </Callout>
        ) : comparison ? (
          <>
            <Card tone="tint" className="web-compare-overall">
              <div className="web-compare-overall__scores">
                <div className="web-compare-score">
                  <span className="web-compare-score__label">Before</span>
                  <div className="web-compare-score__value">
                    <strong>{comparison.overall.before}</strong>
                    <GradePill grade={comparison.before.grade as Grade} />
                  </div>
                  <span className="web-compare-score__meta">
                    {comparison.before.host ?? comparison.before.url ?? "HTML snapshot"} · {formatAuditDate(comparison.before.auditedAt)}
                  </span>
                </div>
                <span className="web-compare-arrow web-compare-arrow--large" aria-hidden="true">
                  →
                </span>
                <div className="web-compare-score">
                  <span className="web-compare-score__label">After</span>
                  <div className="web-compare-score__value">
                    <strong>{comparison.overall.after}</strong>
                    <GradePill grade={comparison.after.grade as Grade} />
                  </div>
                  <span className="web-compare-score__meta">
                    {comparison.after.host ?? comparison.after.url ?? "HTML snapshot"} · {formatAuditDate(comparison.after.auditedAt)}
                  </span>
                </div>
              </div>
              <div className="web-compare-overall__delta">
                <Badge tone={directionTone(comparison.overall.change)} dot>
                  {signed(comparison.overall.delta)} overall · {directionLabel(comparison.overall.change)}
                </Badge>
                <div className="web-compare-overall__actions">
                  <a className={buttonClassName({ variant: "secondary", size: "sm" })} href={reportPath(comparison.before.reportId)}>
                    Open before report
                  </a>
                  <a className={buttonClassName({ variant: "primary", size: "sm" })} href={reportPath(comparison.after.reportId)}>
                    Open after report
                  </a>
                </div>
              </div>
              <div className="web-compare-overall__summary">
                {summaryBadges.map((item) => (
                  <Badge key={item.label} tone={item.tone}>
                    {item.value} {item.label.toLowerCase()}
                  </Badge>
                ))}
              </div>
            </Card>

            <Card title="Category scores" description="Weighted category scores from the same 40-check engine.">
              <div className="web-compare-table" role="table" aria-label="Category score changes">
                <div className="web-compare-table__row web-compare-table__head" role="row">
                  <span role="columnheader">Category</span>
                  <span role="columnheader">Before</span>
                  <span role="columnheader">After</span>
                  <span role="columnheader">Change</span>
                </div>
                {comparison.categories.map((category) => (
                  <div className="web-compare-table__row" role="row" key={category.category}>
                    <span role="cell">
                      <strong>{category.label}</strong>
                    </span>
                    <span role="cell">{scoreOrDash(category.before)}</span>
                    <span role="cell">{scoreOrDash(category.after)}</span>
                    <span role="cell">
                      <Badge tone={directionTone(category.change)}>
                        {signed(category.delta)} {category.change === "unchanged" ? "" : `· ${directionLabel(category.change)}`}
                      </Badge>
                    </span>
                  </div>
                ))}
              </div>
            </Card>

            <div className="web-compare-checks">
              <CheckSection
                title={`Improved checks (${comparison.checks.improved.length})`}
                description="Checks that moved to a better status."
                entries={comparison.checks.improved}
                emptyText="No checks improved between these audits."
              />
              <CheckSection
                title={`Regressed checks (${comparison.checks.regressed.length})`}
                description="Checks that moved to a worse status and deserve attention."
                entries={comparison.checks.regressed}
                emptyText="No checks regressed between these audits."
              />
              <CheckSection
                title={`Added checks (${comparison.checks.added.length})`}
                description="Checks present only in the after report."
                entries={comparison.checks.added}
                emptyText="Both reports ran the same check set."
              />
              <CheckSection
                title={`Removed checks (${comparison.checks.removed.length})`}
                description="Checks present only in the before report."
                entries={comparison.checks.removed}
                emptyText="No checks were removed."
              />
            </div>

            {comparison.checks.unchanged.length > 0 ? (
              <details className="web-compare-unchanged">
                <summary>Unchanged checks ({comparison.checks.unchanged.length})</summary>
                <ul className="web-compare-list">
                  {comparison.checks.unchanged.map((entry) => (
                    <CheckChangeRow key={entry.id} entry={entry} />
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        ) : null}
      </main>

      <SiteFooter />
    </div>
  );
}
