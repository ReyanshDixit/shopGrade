import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "@shopgrade/ui/styles.css";
import "./extension.css";
import { Badge, Button, Callout, Card, EmptyState, GradePill, Logo, ScoreRing, Spinner, formatAuditDate } from "@shopgrade/ui";
import { getBrowserApi, messageFromError } from "./browser";
import { MSG_RUN_AUDIT, isRunAuditResponse } from "./messages";
import {
  clearAudits,
  isAuditableUrl,
  loadAuditSummaries,
  type StoredAuditSummary,
} from "./storage";

interface ActiveTab {
  id: number | null;
  url: string;
  title: string;
  supported: boolean;
}

function readableUrl(raw: string): string {
  if (!raw) return "No active tab";
  try {
    const url = new URL(raw);
    return `${url.hostname}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    return raw;
  }
}

async function openReportTab(id: string): Promise<void> {
  const api = getBrowserApi();
  await api.tabs.create({ url: api.runtime.getURL(`report.html?id=${encodeURIComponent(id)}`) });
}

function HistoryRow({ item, onOpen }: { item: StoredAuditSummary; onOpen: (id: string) => void }): ReactNode {
  return (
    <li>
      <button type="button" className="sg-ext-history__item" onClick={() => onOpen(item.id)} aria-label={`Open report for ${item.host ?? item.url ?? "snapshot"}`}>
        <span className="sg-ext-history__main">
          <span className="sg-ext-history__host">{item.host ?? item.url ?? "HTML snapshot"}</span>
          <span className="sg-ext-history__meta">
            {formatAuditDate(item.auditedAt)}
            {item.legacy ? " · Imported from v1" : ""}
            {item.topFinding ? ` · ${item.topFinding}` : ""}
          </span>
        </span>
        <span className="sg-ext-history__score">
          <strong>{item.overall}</strong>
          <GradePill grade={item.grade} />
        </span>
      </button>
    </li>
  );
}

function PopupApp(): ReactNode {
  const [tab, setTab] = useState<ActiveTab | null>(null);
  const [history, setHistory] = useState<StoredAuditSummary[]>([]);
  const [result, setResult] = useState<StoredAuditSummary | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshHistory = useCallback(async (): Promise<StoredAuditSummary[]> => {
    const api = getBrowserApi();
    const rows = await loadAuditSummaries(api.storage.local);
    setHistory(rows);
    return rows;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap(): Promise<void> {
      try {
        const api = getBrowserApi();
        const tabs = await api.tabs.query({ active: true, currentWindow: true });
        const active = tabs[0];
        const url = active?.url ?? "";
        if (!cancelled) {
          setTab({
            id: typeof active?.id === "number" ? active.id : null,
            url,
            title: active?.title ?? "",
            supported: isAuditableUrl(url),
          });
        }
        await refreshHistory();
      } catch (cause) {
        if (!cancelled) setError(messageFromError(cause, "ShopGrade could not read this tab."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [refreshHistory]);

  const handleAudit = useCallback(async () => {
    if (!tab || tab.id === null || !tab.supported || auditing) return;
    setAuditing(true);
    setError(null);
    setNotice(null);
    try {
      const api = getBrowserApi();
      const response = await api.runtime.sendMessage({ type: MSG_RUN_AUDIT, tabId: tab.id });
      if (isRunAuditResponse(response)) {
        if (response.ok) {
          setResult(response.summary);
          await refreshHistory();
        } else {
          setError(response.message);
        }
      } else {
        setError("The ShopGrade background worker did not respond. Reload the extension and try again.");
      }
    } catch (cause) {
      setError(messageFromError(cause, "The audit could not be completed."));
    } finally {
      setAuditing(false);
    }
  }, [auditing, refreshHistory, tab]);

  const handleOpen = useCallback(async (id: string) => {
    try {
      await openReportTab(id);
    } catch (cause) {
      setError(messageFromError(cause, "The report tab could not be opened."));
    }
  }, []);

  const handleClear = useCallback(async () => {
    const confirmed = typeof window !== "undefined" && typeof window.confirm === "function"
      ? window.confirm("Delete all locally stored ShopGrade reports from this browser?")
      : false;
    if (!confirmed) return;
    try {
      const api = getBrowserApi();
      const removed = await clearAudits(api.storage.local);
      setHistory([]);
      setResult(null);
      setNotice(`Deleted ${removed} stored ${removed === 1 ? "report" : "reports"} from this browser.`);
    } catch (cause) {
      setError(messageFromError(cause, "History could not be cleared."));
    }
  }, []);

  const openableHistory = history.slice(0, 6);

  return (
    <main className="sg-scope sg-ext-popup">
      <header className="sg-ext-head">
        <Logo />
        <Badge tone="lime" dot>
          Local-first
        </Badge>
      </header>

      {loading ? (
        <Card tone="tint">
          <Spinner label="Checking this tab" />
        </Card>
      ) : (
        <>
          <div className="sg-ext-target">
            <span className="sg-ext-target__label">Current tab</span>
            <span className="sg-ext-target__url" title={tab?.url ?? ""}>
              {tab ? readableUrl(tab.url) : "No active tab"}
            </span>
          </div>

          {tab && !tab.supported ? (
            <Callout tone="info" title="Open a storefront tab first">
              ShopGrade audits pages served over http:// or https://. Browser settings pages, new-tab pages and extension pages cannot be audited.
            </Callout>
          ) : null}

          <Button
            variant="accent"
            size="lg"
            block
            loading={auditing}
            loadingLabel="Auditing storefront"
            disabled={!tab || tab.id === null || !tab.supported}
            onClick={() => void handleAudit()}
          >
            Audit this storefront
          </Button>

          {error ? (
            <Callout tone="danger" title="Audit not completed">
              {error}
            </Callout>
          ) : null}
          {notice ? <Callout tone="success">{notice}</Callout> : null}

          {result ? (
            <Card tone="tint" aria-live="polite">
              <div className="sg-ext-result">
                <ScoreRing score={result.overall} size="sm" />
                <div className="sg-ext-result__body">
                  <span className="sg-row">
                    <GradePill grade={result.grade} />
                    <Badge tone="neutral">Grade {result.grade}</Badge>
                  </span>
                  <p className="sg-ext-result__title">{result.topFinding ?? "No failed or warning checks in this audit."}</p>
                  <span className="sg-small sg-muted">
                    {Math.round(result.confidence * 100)}% confidence
                    {typeof result.domMutationBatches === "number" ? ` · ${result.domMutationBatches} DOM batches` : ""}
                  </span>
                </div>
              </div>
              <div style={{ marginTop: 12 }}>
                <Button variant="primary" size="sm" block onClick={() => void handleOpen(result.id)}>
                  Open full report
                </Button>
              </div>
            </Card>
          ) : null}

          {openableHistory.length === 0 ? (
            <EmptyState
              title="No audits on this device yet"
              text="Run your first audit on a storefront tab. Reports stay in this browser and never leave your device."
            />
          ) : (
            <section className="sg-ext-history" aria-label="Recent audits">
              <div className="sg-ext-history__head">
                <h2 className="sg-ext-history__label">Recent audits ({history.length})</h2>
                <Button variant="ghost" size="sm" onClick={() => void handleClear()}>
                  Clear history
                </Button>
              </div>
              <ul className="sg-ext-history__list">
                {openableHistory.map((item) => (
                  <HistoryRow key={item.id} item={item} onOpen={(id) => void handleOpen(id)} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <footer className="sg-ext-foot">
        <span>Reports stay in this browser.</span>
        <span>No page data leaves your device.</span>
      </footer>
    </main>
  );
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(<PopupApp />);
}
