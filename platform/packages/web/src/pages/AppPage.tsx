import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { auditHtml, type AuditReport } from "@shopgrade/core";
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Field,
  GradePill,
  IconArrowRight,
  IconCheck,
  IconGlobe,
  IconShield,
  IconSpark,
  IconTrash,
  Logo,
  Spinner,
  TextArea,
  TextInput,
  Toggle,
  buttonClassName,
  cn,
  formatAuditDate,
} from "@shopgrade/ui";
import {
  type BackendHealth,
  type BillingPlan,
  type CloudAuditListItem,
  type PlanId,
  type UsageSummary,
  connectWorkspace,
  createCheckout,
  createPortal,
  fetchStorefront,
  getBackendHealth,
  getBillingPlans,
  getOrCreateWorkspaceId,
  isSyncEnabled,
  listCloudAudits,
  mockUpgrade,
  normalizeBackendUrl,
  persistBackendBase,
  recordAudit,
  renameWorkspace,
  setSyncEnabled,
  trackAnonymousEvent,
} from "../lib/backend";
import { navigate, reportPath } from "../lib/router";
import { buildSampleReport, SAMPLE_PROBE, SAMPLE_STOREFRONT_NAME } from "../lib/sample";
import {
  clearLocalAudits,
  consentAllowsAnalytics,
  deleteLocalAudit,
  listLocalAudits,
  putLocalAudit,
  readFlash,
  writeFlash,
  type LocalAuditSummary,
} from "../lib/storage";

const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
const PLAN_RANK: Record<PlanId, number> = { free: 0, pro: 1, agency: 2 };

type AuditMethod = "url" | "snapshot" | "sample";

interface AppPageProps {
  backendBase: string;
  onBackendChange(base: string): void;
  query: URLSearchParams;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function stripBillingParams(): void {
  const url = new URL(window.location.href);
  for (const key of ["billing", "plan", "workspace", "session_id"]) url.searchParams.delete(key);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

function planButtonLabel(plan: PlanId, current: PlanId): string {
  if (plan === current) return "Current plan";
  if (plan === "free") return "Switch to Free";
  return PLAN_RANK[plan] > PLAN_RANK[current] ? `Upgrade to ${plan === "pro" ? "Pro" : "Agency"}` : `Switch to ${plan === "pro" ? "Pro" : "Agency"}`;
}

export function AppPage({ backendBase, onBackendChange, query }: AppPageProps): ReactNode {
  const [method, setMethod] = useState<AuditMethod>("url");
  const [url, setUrl] = useState("");
  const [snapshotHtml, setSnapshotHtml] = useState("");
  const [snapshotUrl, setSnapshotUrl] = useState("");
  const [snapshotName, setSnapshotName] = useState("");
  const [busy, setBusy] = useState<AuditMethod | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [localAudits, setLocalAudits] = useState<LocalAuditSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [syncOn, setSyncOn] = useState<boolean>(() => isSyncEnabled());
  const [backendInput, setBackendInput] = useState(backendBase);
  const [backendError, setBackendError] = useState<string | null>(null);

  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [billingProvider, setBillingProvider] = useState<"mock" | "stripe" | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null);
  const [cloudAudits, setCloudAudits] = useState<CloudAuditListItem[]>([]);
  const [workspaceName, setWorkspaceName] = useState("");
  const [whiteLabel, setWhiteLabel] = useState("");
  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const [billingBusy, setBillingBusy] = useState<string | null>(null);

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const sampleRanRef = useRef(false);

  useEffect(() => {
    setBackendInput(backendBase);
  }, [backendBase]);

  const refreshHistory = useCallback(async () => {
    setHistoryError(null);
    try {
      const rows = await listLocalAudits();
      setLocalAudits(rows);
    } catch (cause) {
      setHistoryError(errorMessage(cause, "Local audit history could not be loaded."));
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  const refreshWorkspace = useCallback(async () => {
    if (!backendBase) {
      setHealth(null);
      setUsage(null);
      setPlans([]);
      setBillingProvider(null);
      setCloudAudits([]);
      setWorkspaceError(null);
      setWorkspaceLoading(false);
      return;
    }
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      const workspaceId = getOrCreateWorkspaceId();
      const healthResult = await getBackendHealth(backendBase);
      setHealth(healthResult);
      const [usageResult, plansResult] = await Promise.all([
        connectWorkspace(backendBase, workspaceId),
        getBillingPlans(backendBase),
      ]);
      setUsage(usageResult);
      setPlans(plansResult.plans);
      setBillingProvider(plansResult.provider);
      setWorkspaceName(usageResult.workspace.name);
      setWhiteLabel(usageResult.workspace.whiteLabelName ?? "");
      try {
        const list = await listCloudAudits(backendBase, workspaceId, 10);
        setCloudAudits(list.audits);
      } catch {
        setCloudAudits([]);
      }
    } catch (cause) {
      setHealth(null);
      setUsage(null);
      setPlans([]);
      setBillingProvider(null);
      setCloudAudits([]);
      setWorkspaceError(errorMessage(cause, "The backend could not be reached."));
    } finally {
      setWorkspaceLoading(false);
    }
  }, [backendBase]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const billing = params.get("billing");
    if (billing) {
      if (billing === "success") {
        setNotice("Checkout completed. Your plan updates after the billing webhook is processed.");
      } else if (billing === "cancelled") {
        setNotice("Checkout was cancelled. No plan changes were made.");
      } else if (billing === "portal-mock") {
        setWorkspaceNotice("Mock billing portal: use the plan buttons below to simulate a subscription change.");
      }
      stripBillingParams();
    }
    const flash = readFlash();
    if (flash) setNotice(flash);
  }, []);

  useEffect(() => {
    if (query.get("panel") !== "workspace") return;
    const timer = window.setTimeout(() => workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    return () => window.clearTimeout(timer);
  }, [query]);

  const finalizeAudit = useCallback(
    async (report: AuditReport): Promise<void> => {
      const savedAt = new Date().toISOString();
      await putLocalAudit(report, savedAt);
      void refreshHistory();
      if (consentAllowsAnalytics() && backendBase) {
        void trackAnonymousEvent(backendBase, "audit_completed", { mode: report.mode, grade: report.score.grade });
      }
      if (backendBase && syncOn) {
        try {
          const workspaceId = getOrCreateWorkspaceId();
          await connectWorkspace(backendBase, workspaceId);
          await recordAudit(backendBase, workspaceId, report);
        } catch (cause) {
          writeFlash(`Saved locally. Workspace sync failed: ${errorMessage(cause, "the backend rejected the report.")}`);
        }
      }
      navigate(reportPath(report.id));
    },
    [backendBase, refreshHistory, syncOn],
  );

  const runUrlAudit = useCallback(async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    if (!backendBase) {
      setError("URL audits need a connected backend proxy. Add a backend URL in Workspace & backend, or audit an HTML snapshot instead.");
      return;
    }
    const target = url.trim();
    if (!/^https?:\/\//i.test(target)) {
      setError("Enter a full storefront URL starting with http:// or https://.");
      return;
    }
    setBusy("url");
    try {
      const fetched = await fetchStorefront(backendBase, target);
      if (!fetched.html || fetched.html.trim().length === 0) {
        throw new Error("The storefront returned an empty HTML document.");
      }
      const report = auditHtml(fetched.html, {
        url: fetched.url || target,
        httpHeaders: fetched.headers,
        mode: "web",
        now: Date.now(),
      });
      await finalizeAudit(report);
    } catch (cause) {
      setError(errorMessage(cause, "The URL audit could not be completed."));
    } finally {
      setBusy(null);
    }
  }, [backendBase, busy, finalizeAudit, url]);

  const runSnapshotAudit = useCallback(async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    const html = snapshotHtml.trim();
    if (!html) {
      setError("Paste the page HTML or upload an .html file first.");
      return;
    }
    if (byteLength(html) > MAX_SNAPSHOT_BYTES) {
      setError("This snapshot is larger than the 2 MB browser limit. Trim the HTML or use the CLI, which streams larger files.");
      return;
    }
    const pageUrl = snapshotUrl.trim();
    if (pageUrl && !/^https?:\/\//i.test(pageUrl)) {
      setError("Optional page URL must start with http:// or https://.");
      return;
    }
    setBusy("snapshot");
    try {
      const report = auditHtml(html, {
        url: pageUrl || null,
        mode: "web",
        now: Date.now(),
      });
      await finalizeAudit(report);
    } catch (cause) {
      setError(errorMessage(cause, "The snapshot audit could not be completed."));
    } finally {
      setBusy(null);
    }
  }, [busy, finalizeAudit, snapshotHtml, snapshotUrl]);

  const runSampleAudit = useCallback(async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy("sample");
    try {
      const report = buildSampleReport(Date.now());
      await finalizeAudit(report);
    } catch (cause) {
      setError(errorMessage(cause, "The sample audit could not be completed."));
    } finally {
      setBusy(null);
    }
  }, [busy, finalizeAudit]);

  useEffect(() => {
    if (query.get("sample") !== "1" || sampleRanRef.current) return;
    sampleRanRef.current = true;
    void runSampleAudit();
  }, [query, runSampleAudit]);

  const handleFile = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    if (file.size > MAX_SNAPSHOT_BYTES) {
      setError(`${file.name} is ${(file.size / (1024 * 1024)).toFixed(1)} MB. The browser snapshot limit is 2 MB; use the CLI for larger files.`);
      return;
    }
    try {
      const text = await file.text();
      setSnapshotHtml(text);
      setSnapshotName(file.name);
      setMethod("snapshot");
    } catch (cause) {
      setError(errorMessage(cause, "The HTML file could not be read."));
    }
  }, []);

  const handleDelete = useCallback(
    async (id: string) => {
      const confirmed = window.confirm("Delete this report from this browser? This cannot be undone.");
      if (!confirmed) return;
      try {
        await deleteLocalAudit(id);
        await refreshHistory();
      } catch (cause) {
        setHistoryError(errorMessage(cause, "The report could not be deleted."));
      }
    },
    [refreshHistory],
  );

  const handleClearHistory = useCallback(async () => {
    const confirmed = window.confirm("Delete every locally stored report from this browser? Workspace copies are not affected.");
    if (!confirmed) return;
    try {
      const removed = await clearLocalAudits();
      await refreshHistory();
      setNotice(`Deleted ${removed} local ${removed === 1 ? "report" : "reports"} from this browser.`);
    } catch (cause) {
      setHistoryError(errorMessage(cause, "Local history could not be cleared."));
    }
  }, [refreshHistory]);

  const handleBackendSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setBackendError(null);
      setNotice(null);
      try {
        const normalized = normalizeBackendUrl(backendInput);
        persistBackendBase(normalized);
        const current = new URL(window.location.href);
        if (current.searchParams.has("backend")) {
          current.searchParams.delete("backend");
          window.history.replaceState(null, "", `${current.pathname}${current.search}${current.hash}`);
        }
        onBackendChange(normalized);
        setNotice(normalized ? "Backend URL saved. Connecting to your workspace..." : "Backend cleared. ShopGrade is running in local-only mode.");
      } catch (cause) {
        setBackendError(errorMessage(cause, "Enter a valid backend URL."));
      }
    },
    [backendInput, onBackendChange],
  );

  const handleDisconnect = useCallback(() => {
    persistBackendBase("");
    setBackendInput("");
    setBackendError(null);
    onBackendChange("");
    setNotice("Backend disconnected. ShopGrade is running in local-only mode.");
  }, [onBackendChange]);

  const handleSyncToggle = useCallback((next: boolean) => {
    setSyncOn(next);
    setSyncEnabled(next);
    if (next && backendBase) void refreshWorkspace();
  }, [backendBase, refreshWorkspace]);

  const handleRename = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!backendBase || !usage || savingWorkspace) return;
      const name = workspaceName.trim();
      if (!name) {
        setWorkspaceError("Workspace name cannot be empty.");
        return;
      }
      setSavingWorkspace(true);
      setWorkspaceError(null);
      setWorkspaceNotice(null);
      try {
        const payload: { workspaceId: string; name: string; whiteLabelName?: string | null } = {
          workspaceId: usage.workspace.id,
          name,
        };
        if (usage.plan === "agency") payload.whiteLabelName = whiteLabel.trim() || null;
        await renameWorkspace(backendBase, payload);
        await refreshWorkspace();
        setWorkspaceNotice("Workspace settings saved.");
      } catch (cause) {
        setWorkspaceError(errorMessage(cause, "Workspace settings could not be saved."));
      } finally {
        setSavingWorkspace(false);
      }
    },
    [backendBase, refreshWorkspace, savingWorkspace, usage, whiteLabel, workspaceName],
  );

  const handlePlanClick = useCallback(
    async (plan: PlanId) => {
      if (!backendBase || !usage || billingBusy) return;
      setBillingBusy(plan);
      setWorkspaceError(null);
      setWorkspaceNotice(null);
      try {
        const workspaceId = usage.workspace.id;
        if (billingProvider === "mock") {
          await mockUpgrade(backendBase, workspaceId, plan);
          await refreshWorkspace();
          setWorkspaceNotice(`Plan changed to ${plan} with mock billing. No payment was taken.`);
          return;
        }
        if (plan === "free") {
          const portal = await createPortal(backendBase, workspaceId);
          window.location.assign(portal.url);
          return;
        }
        const checkout = await createCheckout(backendBase, workspaceId, plan);
        if (checkout.provider === "mock") {
          await mockUpgrade(backendBase, workspaceId, plan);
          await refreshWorkspace();
          setWorkspaceNotice(`Plan changed to ${plan} with mock billing. No payment was taken.`);
        } else {
          window.location.assign(checkout.url);
        }
      } catch (cause) {
        setWorkspaceError(errorMessage(cause, "Could not start the plan change."));
      } finally {
        setBillingBusy(null);
      }
    },
    [backendBase, billingBusy, billingProvider, refreshWorkspace, usage],
  );

  const handlePortal = useCallback(async () => {
    if (!backendBase || !usage || billingBusy) return;
    if (billingProvider === "mock") {
      setWorkspaceNotice("Mock billing has no external portal. Use the plan buttons below to simulate a subscription change.");
      return;
    }
    setBillingBusy("portal");
    setWorkspaceError(null);
    try {
      const portal = await createPortal(backendBase, usage.workspace.id);
      window.location.assign(portal.url);
    } catch (cause) {
      setWorkspaceError(errorMessage(cause, "The billing portal could not be opened."));
    } finally {
      setBillingBusy(null);
    }
  }, [backendBase, billingBusy, billingProvider, usage]);

  const snapshotBytes = byteLength(snapshotHtml);
  const urlDisabled = Boolean(busy) || !backendBase || !url.trim();
  const activePlan = usage?.plan ?? null;

  return (
    <div className="sg-scope web-page web-app-page">
      <header className="web-appbar">
        <div className="web-appbar__inner">
          <a href="/" className="web-nav__brand" aria-label="ShopGrade home">
            <Logo />
          </a>
          <div className="web-appbar__right">
            <Badge tone={backendBase ? (health ? "pass" : "warn") : "neutral"} dot>
              {backendBase ? (health ? "Backend connected" : workspaceLoading ? "Connecting" : "Backend unreachable") : "Local-only mode"}
            </Badge>
            <a className={buttonClassName({ variant: "ghost", size: "sm" })} href="/">
              Home
            </a>
          </div>
        </div>
      </header>

      <main className="web-container web-app">
        <div className="web-app__intro">
          <div>
            <span className="web-eyebrow">Audit workspace</span>
            <h1>Audit a storefront</h1>
            <p>
              Run the same 40-check engine used by the extension and CLI. Pick a connected URL proxy, paste an HTML snapshot, or start
              with the bundled sample storefront.
            </p>
          </div>
          <div className="web-app__intro-badges">
            <Badge tone="lime" dot>
              Local-first
            </Badge>
            <Badge tone="neutral">
              {localAudits.length} local {localAudits.length === 1 ? "report" : "reports"}
            </Badge>
          </div>
        </div>

        {notice ? (
          <Callout tone="success" title="Update">
            {notice}
          </Callout>
        ) : null}

        <div className="web-app__layout">
          <div className="web-app__primary">
            <Card
              title="New audit"
              description="Scores are computed in this tab. Only the report JSON can be synced to your workspace, never raw HTML."
              className="web-audit-card"
            >
              <div className="web-methods" role="tablist" aria-label="Audit input method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={method === "url"}
                  className={cn("web-method", method === "url" && "web-method--active")}
                  onClick={() => setMethod("url")}
                >
                  <span className="web-method__icon" aria-hidden="true">
                    <IconGlobe />
                  </span>
                  <span>
                    <strong>Storefront URL</strong>
                    <small>Fetch through your backend proxy</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={method === "snapshot"}
                  className={cn("web-method", method === "snapshot" && "web-method--active")}
                  onClick={() => setMethod("snapshot")}
                >
                  <span className="web-method__icon" aria-hidden="true">
                    <IconShield />
                  </span>
                  <span>
                    <strong>HTML snapshot</strong>
                    <small>Paste or upload saved HTML</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={method === "sample"}
                  className={cn("web-method", method === "sample" && "web-method--active")}
                  onClick={() => setMethod("sample")}
                >
                  <span className="web-method__icon" aria-hidden="true">
                    <IconSpark />
                  </span>
                  <span>
                    <strong>Sample storefront</strong>
                    <small>Synthetic probe, full score</small>
                  </span>
                </button>
              </div>

              <div className="web-method-panel">
                {method === "url" ? (
                  <div className="web-method-panel__body">
                    {!backendBase ? (
                      <Callout tone="info" title="Connect a backend to audit URLs">
                        URL audits use your self-hosted backend&apos;s SSRF-safe proxy. Add a backend URL in Workspace &amp; backend,
                        or switch to HTML snapshot or the sample storefront, which work without a backend.
                      </Callout>
                    ) : null}
                    <Field
                      label="Storefront URL"
                      htmlFor="audit-url"
                      hint="Query strings and fragments are stripped before the URL is stored in the report."
                    >
                      <TextInput
                        id="audit-url"
                        type="url"
                        inputMode="url"
                        autoComplete="url"
                        placeholder="https://your-store.myshopify.com/collections/all"
                        value={url}
                        onChange={(event) => setUrl(event.target.value)}
                        disabled={Boolean(busy)}
                      />
                    </Field>
                    <div className="web-method-actions">
                      <Button
                        variant="accent"
                        size="lg"
                        loading={busy === "url"}
                        loadingLabel="Fetching and auditing"
                        disabled={urlDisabled}
                        onClick={() => void runUrlAudit()}
                      >
                        Audit URL via proxy <IconArrowRight aria-hidden="true" />
                      </Button>
                      <p className="web-method-hint">
                        Proxy audits score static page signals with no field metrics. Use the extension or CLI with a real browser probe for
                        LCP, CLS and TBT.
                      </p>
                    </div>
                  </div>
                ) : null}

                {method === "snapshot" ? (
                  <div className="web-method-panel__body">
                    <div className="web-snapshot-head">
                      <span className="web-snapshot-meta">
                        {snapshotName ? `Loaded: ${snapshotName} · ` : ""}
                        {snapshotBytes.toLocaleString()} bytes of 2 MB limit
                      </span>
                      <label className={buttonClassName({ variant: "secondary", size: "sm" })}>
                        Upload HTML file
                        <input type="file" accept=".html,.htm,text/html" className="web-sr-only-input" onChange={(event) => void handleFile(event)} />
                      </label>
                    </div>
                    <Field
                      label="Page HTML"
                      htmlFor="audit-snapshot"
                      hint="View source in your browser and copy the full document. Field metrics are skipped in snapshot mode instead of guessed."
                    >
                      <TextArea
                        id="audit-snapshot"
                        rows={10}
                        spellCheck={false}
                        placeholder={'<!doctype html><html lang="en"><head>…</head><body>…</body></html>'}
                        value={snapshotHtml}
                        onChange={(event) => setSnapshotHtml(event.target.value)}
                        disabled={Boolean(busy)}
                      />
                    </Field>
                    <Field
                      label="Page URL (optional)"
                      htmlFor="audit-snapshot-url"
                      hint="Used to resolve relative links and the HTTPS check. Stored without query string or fragment."
                    >
                      <TextInput
                        id="audit-snapshot-url"
                        type="url"
                        inputMode="url"
                        placeholder="https://your-store.myshopify.com/products/example"
                        value={snapshotUrl}
                        onChange={(event) => setSnapshotUrl(event.target.value)}
                        disabled={Boolean(busy)}
                      />
                    </Field>
                    <div className="web-method-actions">
                      <Button
                        variant="accent"
                        size="lg"
                        loading={busy === "snapshot"}
                        loadingLabel="Auditing snapshot"
                        disabled={Boolean(busy) || !snapshotHtml.trim()}
                        onClick={() => void runSnapshotAudit()}
                      >
                        Audit snapshot <IconArrowRight aria-hidden="true" />
                      </Button>
                      <p className="web-method-hint">Snapshots stay in this browser. Only the audit report can sync to your workspace.</p>
                    </div>
                  </div>
                ) : null}

                {method === "sample" ? (
                  <div className="web-method-panel__body">
                    <Callout tone="brand" title={`Bundled sample: ${SAMPLE_STOREFRONT_NAME}`}>
                      A curated healthy Shopify-like storefront page plus a synthetic runtime probe (LCP {SAMPLE_PROBE.lcpMs} ms, CLS{" "}
                      {SAMPLE_PROBE.cls}, TBT {SAMPLE_PROBE.tbtMs} ms, TTFB {SAMPLE_PROBE.navigation?.ttfbMs} ms). Use it to see how
                      field metrics and all six categories affect the score before auditing a real store.
                    </Callout>
                    <div className="web-method-actions">
                      <Button
                        variant="accent"
                        size="lg"
                        loading={busy === "sample"}
                        loadingLabel="Running sample audit"
                        disabled={Boolean(busy)}
                        onClick={() => void runSampleAudit()}
                      >
                        Run sample audit <IconArrowRight aria-hidden="true" />
                      </Button>
                      <p className="web-method-hint">
                        The probe is synthetic demo data, not a measurement of your store. Live field metrics come from the extension or
                        CLI.
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>

              {error ? (
                <div className="web-method-feedback">
                  <Callout tone="danger" title="Audit not completed">
                    {error}
                  </Callout>
                </div>
              ) : null}

              <div className="web-sync-row">
                <div>
                  <strong>Workspace sync</strong>
                  <span>
                    {backendBase
                      ? `When on, new report JSON (scores, evidence, redacted URL, never HTML) is saved to ${new URL(backendBase).host}.`
                      : "Local-only mode. Configure a backend to sync reports, create share links and annotate with a team."}
                  </span>
                </div>
                <Toggle
                  checked={syncOn && Boolean(backendBase)}
                  onChange={handleSyncToggle}
                  disabled={!backendBase}
                  label="Workspace sync"
                  hideLabel
                />
              </div>
            </Card>

            <Card
              title="Local history"
              description="Stored on this device in IndexedDB. Workspace sync does not remove or replace these local copies."
              actions={
                <div className="web-history-actions">
                  <a
                    className={buttonClassName({ variant: "secondary", size: "sm" })}
                    href="/compare"
                    aria-disabled={localAudits.length < 2}
                    onClick={(event) => {
                      if (localAudits.length < 2) event.preventDefault();
                    }}
                  >
                    Compare two
                  </a>
                  <Button variant="ghost" size="sm" disabled={localAudits.length === 0} onClick={() => void handleClearHistory()}>
                    Clear all
                  </Button>
                </div>
              }
            >
              {historyLoading ? (
                <Spinner label="Loading local history" />
              ) : historyError ? (
                <Callout tone="danger" title="History unavailable">
                  {historyError}
                </Callout>
              ) : localAudits.length === 0 ? (
                <EmptyState
                  title="No local audits yet"
                  text="Run your first audit above. Reports stay in this browser until you delete them, and you can export Markdown or JSON at any time."
                  action={
                    <Button variant="secondary" size="sm" onClick={() => setMethod("sample")}>
                      Try the sample storefront
                    </Button>
                  }
                />
              ) : (
                <ul className="web-history">
                  {localAudits.map((item) => (
                    <li className="web-history__item" key={item.id}>
                      <button type="button" className="web-history__open" onClick={() => navigate(reportPath(item.id))}>
                        <span className="web-history__score">{item.overall}</span>
                        <span className="web-history__body">
                          <span className="web-history__title-row">
                            <strong>{item.host ?? item.url ?? "HTML snapshot"}</strong>
                            <GradePill grade={item.grade} />
                            {item.hasAiReview ? <Badge tone="brand">AI review</Badge> : null}
                          </span>
                          <span className="web-history__meta">
                            {formatAuditDate(item.auditedAt)} · {item.mode} · {Math.round(item.confidence * 100)}% confidence
                            {item.topFinding ? ` · ${item.topFinding}` : ""}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="web-icon-button"
                        aria-label={`Delete local report for ${item.host ?? item.url ?? "HTML snapshot"}`}
                        onClick={() => void handleDelete(item.id)}
                      >
                        <IconTrash aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <aside className="web-app__side">
            <Card tone="tint" title="Privacy defaults" description="Built into every surface, not an afterthought.">
              <ul className="web-privacy-list">
                <li>
                  <IconShield aria-hidden="true" />
                  <div>
                    <strong>HTML stays local</strong>
                    <span>The engine parses page HTML in memory. Saved reports never contain raw HTML.</span>
                  </div>
                </li>
                <li>
                  <IconCheck aria-hidden="true" />
                  <div>
                    <strong>URLs are redacted</strong>
                    <span>Query strings and fragments are removed before storage, sharing or AI review.</span>
                  </div>
                </li>
                <li>
                  <IconSpark aria-hidden="true" />
                  <div>
                    <strong>AI is opt-in per report</strong>
                    <span>Only non-PII findings and redacted URLs are sent to the endpoint you choose.</span>
                  </div>
                </li>
              </ul>
              <div className="web-privacy-links">
                <a href="/privacy">Privacy policy</a>
                <a href="/terms">Terms of service</a>
              </div>
            </Card>

            <div ref={workspaceRef}>
              <Card
                title="Workspace & backend"
                description="Optional self-hosted Fastify + tRPC backend for URL audits, synced reports, annotations, share links, white-label reports and usage-based plans."
              >
                {workspaceNotice ? (
                  <div className="web-workspace-feedback">
                    <Callout tone="success">{workspaceNotice}</Callout>
                  </div>
                ) : null}

                <form className="web-backend-form" onSubmit={handleBackendSubmit}>
                  <Field
                    label="Backend URL"
                    htmlFor="backend-url"
                    hint="Leave empty for local-only mode. Example: http://localhost:4318"
                    error={backendError}
                  >
                    <div className="web-inline-form">
                      <TextInput
                        id="backend-url"
                        type="url"
                        inputMode="url"
                        autoComplete="off"
                        placeholder="http://localhost:4318"
                        value={backendInput}
                        onChange={(event) => setBackendInput(event.target.value)}
                      />
                      <Button type="submit" variant="primary" size="md">
                        Save
                      </Button>
                    </div>
                  </Field>
                  {backendBase ? (
                    <Button variant="ghost" size="sm" onClick={handleDisconnect}>
                      Disconnect and stay local-only
                    </Button>
                  ) : null}
                </form>

                {backendBase ? (
                  <div className="web-workspace-status">
                    {workspaceLoading && !usage ? (
                      <Spinner label="Connecting to backend" />
                    ) : health ? (
                      <div className="web-health">
                        <Badge tone="pass" dot>
                          Connected
                        </Badge>
                        <span>
                          {health.service} · {health.repository === "postgres" ? "Postgres persistence" : "in-memory dev repository"} ·{" "}
                          {health.billing === "stripe" ? "Stripe billing" : "mock billing"} · AI{" "}
                          {health.aiConfigured ? "configured" : "not configured"}
                        </span>
                      </div>
                    ) : null}

                    {workspaceError ? (
                      <Callout tone="warn" title="Workspace not connected">
                        {workspaceError}{" "}
                        <button type="button" className="web-link-button" onClick={() => void refreshWorkspace()}>
                          Retry connection
                        </button>
                      </Callout>
                    ) : null}

                    {usage ? (
                      <>
                        <div className="web-usage">
                          <div className="web-usage__row">
                            <div className="web-usage__head">
                              <span>Audits this month</span>
                              <strong>
                                {usage.auditsUsed} / {usage.auditsLimit}
                              </strong>
                            </div>
                            <div className="web-meter" role="progressbar" aria-label="Audit usage" aria-valuemin={0} aria-valuemax={usage.auditsLimit} aria-valuenow={usage.auditsUsed}>
                              <span style={{ width: `${Math.min(100, Math.round((usage.auditsUsed / usage.auditsLimit) * 100))}%` }} />
                            </div>
                          </div>
                          <div className="web-usage__row">
                            <div className="web-usage__head">
                              <span>AI reviews this month</span>
                              <strong>
                                {usage.aiReviewsUsed} / {usage.aiReviewsLimit}
                              </strong>
                            </div>
                            <div className="web-meter" role="progressbar" aria-label="AI review usage" aria-valuemin={0} aria-valuemax={usage.aiReviewsLimit} aria-valuenow={usage.aiReviewsUsed}>
                              <span style={{ width: `${Math.min(100, Math.round((usage.aiReviewsUsed / usage.aiReviewsLimit) * 100))}%` }} />
                            </div>
                          </div>
                        </div>

                        <form className="web-workspace-form" onSubmit={(event) => void handleRename(event)}>
                          <Field label="Workspace name" htmlFor="workspace-name">
                            <TextInput
                              id="workspace-name"
                              value={workspaceName}
                              maxLength={60}
                              onChange={(event) => setWorkspaceName(event.target.value)}
                              disabled={savingWorkspace}
                            />
                          </Field>
                          {usage.plan === "agency" ? (
                            <Field
                              label="White-label name"
                              htmlFor="workspace-white-label"
                              hint="Shown on shared reports instead of ShopGrade. Max 60 characters."
                            >
                              <TextInput
                                id="workspace-white-label"
                                value={whiteLabel}
                                maxLength={60}
                                placeholder="Your agency name"
                                onChange={(event) => setWhiteLabel(event.target.value)}
                                disabled={savingWorkspace}
                              />
                            </Field>
                          ) : (
                            <p className="web-form-note">White-label shared reports are available on the Agency plan.</p>
                          )}
                          <div className="web-workspace-form__actions">
                            <Button type="submit" variant="secondary" size="sm" loading={savingWorkspace} loadingLabel="Saving">
                              Save workspace
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              loading={billingBusy === "portal"}
                              loadingLabel="Opening portal"
                              onClick={() => void handlePortal()}
                            >
                              Billing portal
                            </Button>
                          </div>
                        </form>

                        {plans.length > 0 ? (
                          <div className="web-plan-list" aria-label="Workspace plans">
                            <div className="web-plan-list__head">
                              <strong>Plan</strong>
                              <Badge tone={usage.plan === "free" ? "neutral" : "brand"}>
                                {plans.find((plan) => plan.id === usage.plan)?.name ?? usage.plan}
                              </Badge>
                            </div>
                            {plans.map((plan) => (
                              <div className={cn("web-plan-row", plan.id === activePlan && "web-plan-row--current")} key={plan.id}>
                                <div className="web-plan-row__main">
                                  <strong>
                                    {plan.name} · ${plan.priceMonthlyUsd}/mo
                                  </strong>
                                  <span>
                                    {plan.auditLimitPerMonth.toLocaleString()} audits · {plan.aiReviewLimitPerMonth} AI reviews · {plan.seats}{" "}
                                    {plan.seats === 1 ? "seat" : "seats"} · {plan.shareExpiryDays}-day shares
                                  </span>
                                </div>
                                <Button
                                  variant={plan.id === activePlan ? "secondary" : PLAN_RANK[plan.id] > PLAN_RANK[usage.plan] ? "accent" : "secondary"}
                                  size="sm"
                                  disabled={plan.id === activePlan || billingBusy !== null}
                                  loading={billingBusy === plan.id}
                                  loadingLabel="Updating"
                                  onClick={() => void handlePlanClick(plan.id)}
                                >
                                  {planButtonLabel(plan.id, usage.plan)}
                                </Button>
                              </div>
                            ))}
                            <p className="web-form-note">
                              {billingProvider === "mock"
                                ? "Billing provider is mock: plan switches are simulated on this backend and take no payment. Set BILLING_PROVIDER=stripe for live subscriptions."
                                : "Stripe checkout opens in a secure Stripe page. Plan changes apply after the signed webhook confirms payment."}
                            </p>
                            <p className="web-workspace-id">
                              Workspace ID <code>{usage.workspace.id}</code> · period {usage.period}
                            </p>
                          </div>
                        ) : null}

                        {cloudAudits.length > 0 ? (
                          <div className="web-cloud-history">
                            <div className="web-plan-list__head">
                              <strong>Cloud audits</strong>
                              <Badge tone="neutral">{cloudAudits.length} recent</Badge>
                            </div>
                            <ul className="web-cloud-history__list">
                              {cloudAudits.map((item) => (
                                <li key={item.id}>
                                  <button type="button" className="web-cloud-row" onClick={() => navigate(reportPath(item.id))}>
                                    <span className="web-cloud-row__main">
                                      <strong>{item.host ?? item.url ?? "HTML snapshot"}</strong>
                                      <span>
                                        {formatAuditDate(item.auditedAt)} · {item.mode}
                                        {item.shared ? " · shared" : ""}
                                      </span>
                                    </span>
                                    <span className="web-cloud-row__score">
                                      {item.overall} <GradePill grade={item.grade} />
                                    </span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                ) : (
                  <div className="web-workspace-empty">
                    <Callout tone="info" title="Running in local-only mode">
                      Snapshot audits, sample audits, local history and AI review work without a backend. Add a backend URL above to enable
                      URL audits through the SSRF-safe proxy, synced cloud reports, annotations, share links, white-label reports and
                      billing.
                    </Callout>
                  </div>
                )}
              </Card>
            </div>
          </aside>
        </div>
      </main>

      <footer className="web-appfoot">
        <div className="web-container web-appfoot__inner">
          <span>ShopGrade web app · same engine as the extension and CLI</span>
          <span>
            <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/">Home</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
