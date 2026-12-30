import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "@shopgrade/ui/styles.css";
import "./extension.css";
import { renderMarkdownReport, type AuditReport } from "@shopgrade/core";
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  GradePill,
  Logo,
  ReportView,
  ScoreRing,
  Spinner,
  formatAuditDate,
} from "@shopgrade/ui";
import { getBrowserApi, messageFromError } from "./browser";
import { loadAuditReport, loadAuditSummaries, type StoredAuditSummary } from "./storage";

type ReportState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "empty" }
  | { status: "legacy"; summary: StoredAuditSummary }
  | { status: "ready"; report: AuditReport; summary: StoredAuditSummary };

function safeFileStem(summary: StoredAuditSummary): string {
  const host = (summary.host ?? "shopgrade-audit").replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "");
  const date = summary.auditedAt.slice(0, 10);
  return `shopgrade-${host || "audit"}-${date}`;
}

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function LegacySummaryView({ summary }: { summary: StoredAuditSummary }): ReactNode {
  return (
    <main className="sg-scope sg-ext-report">
      <div className="sg-ext-legacy">
        <div className="sg-ext-report__bar">
          <Logo />
          <Badge tone="neutral">Legacy import</Badge>
        </div>
        <Callout tone="info" title="Summary imported from an older ShopGrade version">
          Older versions stored only the overall score and a few summary fields. The original 28-check report no longer exists on this device, so the
          summary is preserved below. Run a fresh audit for full evidence and fixes.
        </Callout>
        <Card>
          <div className="sg-ext-legacy__score">
            <ScoreRing score={summary.overall} size="sm" />
            <GradePill grade={summary.grade} />
            <span className="sg-small sg-muted">{Math.round(summary.confidence * 100)}% confidence</span>
          </div>
          <dl className="sg-ext-legacy__meta" style={{ marginTop: 18 }}>
            <dt>Storefront</dt>
            <dd>{summary.url ?? summary.host ?? "HTML snapshot"}</dd>
            <dt>Audited</dt>
            <dd>{formatAuditDate(summary.auditedAt)}</dd>
            <dt>Mode</dt>
            <dd>{summary.mode}</dd>
            <dt>Top finding</dt>
            <dd>{summary.topFinding ?? "Not stored in the legacy schema"}</dd>
          </dl>
        </Card>
      </div>
    </main>
  );
}

function ReportPage(): ReactNode {
  const [state, setState] = useState<ReportState>({ status: "loading" });
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const api = getBrowserApi();
        const summaries = await loadAuditSummaries(api.storage.local);
        const params = new URLSearchParams(window.location.search);
        const requestedId = params.get("id");
        const summary = requestedId ? summaries.find((row) => row.id === requestedId) : summaries[0];
        if (!summary) {
          if (!cancelled) setState({ status: "empty" });
          return;
        }
        if (!summary.hasReport) {
          if (!cancelled) setState({ status: "legacy", summary });
          return;
        }
        const report = await loadAuditReport(api.storage.local, summary.id);
        if (!report) {
          if (!cancelled) setState({ status: "legacy", summary: { ...summary, hasReport: false } });
          return;
        }
        if (!cancelled) {
          document.title = `ShopGrade report · ${report.host ?? report.url ?? "HTML snapshot"}`;
          setState({ status: "ready", report, summary });
        }
      } catch (cause) {
        if (!cancelled) setState({ status: "error", message: messageFromError(cause, "The report could not be loaded.") });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCopyMarkdown = useCallback(async (report: AuditReport) => {
    setActionError(null);
    try {
      await navigator.clipboard.writeText(renderMarkdownReport(report));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (cause) {
      setActionError(messageFromError(cause, "Clipboard access was blocked. Use Export Markdown instead."));
    }
  }, []);

  if (state.status === "loading") {
    return (
      <main className="sg-scope sg-ext-report">
        <div className="sg-ext-legacy">
          <Logo />
          <Card tone="tint">
            <Spinner label="Loading local report" />
          </Card>
        </div>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className="sg-scope sg-ext-report">
        <div className="sg-ext-legacy">
          <Logo />
          <Callout tone="danger" title="Report could not be loaded">
            {state.message}
          </Callout>
        </div>
      </main>
    );
  }

  if (state.status === "empty") {
    return (
      <main className="sg-scope sg-ext-report">
        <div className="sg-ext-legacy">
          <Logo />
          <EmptyState
            title="No audit selected"
            text="Open the ShopGrade popup on a storefront tab and run an audit. Reports are stored locally in this browser."
          />
        </div>
      </main>
    );
  }

  if (state.status === "legacy") {
    return (
      <div className="sg-scope">
        <LegacySummaryView summary={state.summary} />
      </div>
    );
  }

  const { report, summary } = state;
  const stem = safeFileStem(summary);
  const markdown = renderMarkdownReport(report);

  return (
    <main className="sg-scope sg-ext-report">
      <div className="sg-ext-report__inner">
        <div className="sg-ext-report__bar">
          <div className="sg-ext-report__bar-left">
            <Logo />
            <Badge tone="brand" dot>
              {summary.legacy ? "Imported v1 report" : "Extension audit"}
            </Badge>
            {typeof summary.domMutationBatches === "number" ? (
              <Badge tone="neutral">{summary.domMutationBatches} DOM mutation batches observed</Badge>
            ) : null}
          </div>
          <div className="sg-ext-report__bar-right">
            <Button variant="secondary" size="sm" onClick={() => void handleCopyMarkdown(report)}>
              {copied ? "Copied Markdown" : "Copy Markdown"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => downloadFile(`${stem}.md`, markdown, "text/markdown;charset=utf-8")}
            >
              Export Markdown
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => downloadFile(`${stem}.json`, `${JSON.stringify(report, null, 2)}\n`, "application/json")}
            >
              Export JSON
            </Button>
          </div>
        </div>
        {actionError ? (
          <Callout tone="warn" title="Action failed">
            {actionError}
          </Callout>
        ) : null}
        <ReportView report={report} showBranding />
      </div>
    </main>
  );
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(<ReportPage />);
}
