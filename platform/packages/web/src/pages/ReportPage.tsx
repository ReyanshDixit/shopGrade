import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  buildAiReviewPayload,
  renderMarkdownReport,
  requestAiReview,
  type AiProvider,
  type AiReviewConfig,
  type AuditReport,
} from "@shopgrade/core";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  IconSpark,
  IconTrash,
  Logo,
  ReportView,
  SelectInput,
  Spinner,
  TextArea,
  TextInput,
  buttonClassName,
  cn,
  formatAuditDate,
} from "@shopgrade/ui";
import {
  AUTHOR_STORAGE_KEY,
  BackendError,
  type Annotation,
  type CloudAuditRecord,
  type ShareResult,
  type SharedReportResponse,
  type UsageSummary,
  connectWorkspace,
  createAnnotation,
  getCloudAudit,
  getOrCreateWorkspaceId,
  getSharedReport,
  getWorkspaceUsage,
  listAnnotations,
  readAiConfig,
  readAiKey,
  recordAudit,
  removeAnnotation,
  saveAiConfig,
  saveAiKey,
  shareAudit,
  trackAnonymousEvent,
  updateAnnotation,
} from "../lib/backend";
import { navigate } from "../lib/router";
import {
  consentAllowsAnalytics,
  getLocalAudit,
  putLocalAudit,
  readFlash,
  readJsonSetting,
  writeJsonSetting,
} from "../lib/storage";

type ReportOrigin = "local" | "cloud" | "share";

interface ShareViewState {
  token: string;
  url: string;
  expiresAt: string | null;
  createdAt: string | null;
}

interface ReportPageProps {
  id: string;
  query: URLSearchParams;
  backendBase: string;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

function safeFileStem(report: AuditReport): string {
  const host = (report.host ?? "shopgrade-audit").replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "");
  return `shopgrade-${host || "audit"}-${report.auditedAt.slice(0, 10)}`;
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

function ReportFrame({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="sg-scope web-page web-report-page">
      <header className="web-appbar">
        <div className="web-appbar__inner">
          <a href="/" className="web-nav__brand" aria-label="ShopGrade home">
            <Logo />
          </a>
          <div className="web-appbar__right">
            <a className={buttonClassName({ variant: "ghost", size: "sm" })} href="/app">
              Audit workspace
            </a>
            <a className={buttonClassName({ variant: "secondary", size: "sm" })} href="/app?sample=1">
              Run sample audit
            </a>
          </div>
        </div>
      </header>
      <main className="web-container web-report-container">{children}</main>
    </div>
  );
}

export function ReportPage({ id, query, backendBase }: ReportPageProps): ReactNode {
  const shareToken = query.get("share");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [report, setReport] = useState<AuditReport | null>(null);
  const [origin, setOrigin] = useState<ReportOrigin>("local");
  const [localSaved, setLocalSaved] = useState(false);
  const [whiteLabelName, setWhiteLabelName] = useState<string | null>(null);
  const [shareMeta, setShareMeta] = useState<{ sharedAt: string; expiresAt: string } | null>(null);

  const [flash, setFlash] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);

  const [cloudAudit, setCloudAudit] = useState<CloudAuditRecord | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [cloudChecking, setCloudChecking] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [shareInfo, setShareInfo] = useState<ShareViewState | null>(null);
  const [sharing, setSharing] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [annotationsLoading, setAnnotationsLoading] = useState(false);
  const [annotationError, setAnnotationError] = useState<string | null>(null);
  const [annotationAuthor, setAnnotationAuthor] = useState(() => readJsonSetting<string>(AUTHOR_STORAGE_KEY, ""));
  const [annotationCheckId, setAnnotationCheckId] = useState("");
  const [annotationBody, setAnnotationBody] = useState("");
  const [annotationBusy, setAnnotationBusy] = useState(false);
  const [annotationUpdatingId, setAnnotationUpdatingId] = useState<string | null>(null);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiProvider>(() => readAiConfig().provider);
  const [aiEndpoint, setAiEndpoint] = useState(() => readAiConfig().endpoint);
  const [aiModel, setAiModel] = useState(() => readAiConfig().model);
  const [aiKey, setAiKey] = useState(() => readAiKey());
  const [aiConsent, setAiConsent] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      setLoading(true);
      setLoadError(null);
      setReport(null);
      setCloudAudit(null);
      setUsage(null);
      setCloudError(null);
      setAnnotations([]);
      setShareInfo(null);
      setWhiteLabelName(null);
      setShareMeta(null);
      setFlash(readFlash());
      setActionError(null);
      try {
        if (shareToken) {
          if (!backendBase) {
            throw new Error(
              "This shared report link needs a ShopGrade backend. Open it with a backend query parameter or from the configured app.",
            );
          }
          const shared: SharedReportResponse = await getSharedReport(backendBase, shareToken);
          if (cancelled) return;
          setReport(shared.report);
          setOrigin("share");
          setLocalSaved(false);
          setWhiteLabelName(shared.whiteLabelName);
          setShareMeta({ sharedAt: shared.sharedAt, expiresAt: shared.expiresAt });
          return;
        }
        const local = await getLocalAudit(id);
        if (local) {
          if (cancelled) return;
          setReport(local.report);
          setOrigin("local");
          setLocalSaved(true);
          return;
        }
        if (backendBase) {
          const workspaceId = getOrCreateWorkspaceId();
          const cloud = await getCloudAudit(backendBase, workspaceId, id);
          if (cloud) {
            if (cancelled) return;
            setReport(cloud.report);
            setOrigin("cloud");
            setLocalSaved(false);
            setCloudAudit(cloud);
            return;
          }
        }
        throw new Error("Report not found in local history or the connected workspace. It may have been deleted or belong to another browser.");
      } catch (cause) {
        if (!cancelled) setLoadError(errorMessage(cause, "The report could not be loaded."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [backendBase, id, shareToken]);

  useEffect(() => {
    if (report) {
      const label = report.host ?? report.url ?? "HTML snapshot";
      document.title = `${report.score.overall}/100 · ${report.score.grade} · ShopGrade report for ${label}`;
    }
    return () => {
      document.title = "ShopGrade · Shopify storefront audits without the guesswork";
    };
  }, [report]);

  const buildShareUrl = useCallback(
    (token: string): string => {
      const params = new URLSearchParams({ share: token });
      if (backendBase) params.set("backend", backendBase);
      return `${window.location.origin}/report/shared?${params.toString()}`;
    },
    [backendBase],
  );

  const refreshCloud = useCallback(async (): Promise<void> => {
    if (!backendBase || !report || origin === "share") return;
    setCloudChecking(true);
    setCloudError(null);
    const workspaceId = getOrCreateWorkspaceId();
    try {
      let nextUsage: UsageSummary;
      try {
        nextUsage = await getWorkspaceUsage(backendBase, workspaceId);
      } catch (cause) {
        if (cause instanceof BackendError && cause.code === "NOT_FOUND") {
          setUsage(null);
          setCloudAudit(null);
          setAnnotations([]);
          return;
        }
        throw cause;
      }
      setUsage(nextUsage);
      let cloud: CloudAuditRecord | null = null;
      try {
        cloud = await getCloudAudit(backendBase, workspaceId, report.id);
      } catch (cause) {
        if (!(cause instanceof BackendError) || cause.code !== "NOT_FOUND") throw cause;
      }
      setCloudAudit(cloud);
      if (!cloud) {
        setAnnotations([]);
        setShareInfo(null);
        return;
      }
      if (cloud.shareToken) {
        const token = cloud.shareToken;
        setShareInfo((previous) =>
          previous && previous.token === token
            ? previous
            : { token, url: buildShareUrl(token), expiresAt: null, createdAt: cloud?.sharedAt ?? null },
        );
      } else {
        setShareInfo(null);
      }
      setAnnotationsLoading(true);
      try {
        const list = await listAnnotations(backendBase, workspaceId, report.id);
        setAnnotations(list.annotations);
      } catch (cause) {
        setAnnotationError(errorMessage(cause, "Annotations could not be loaded."));
      } finally {
        setAnnotationsLoading(false);
      }
    } catch (cause) {
      setCloudError(errorMessage(cause, "Workspace status could not be loaded."));
    } finally {
      setCloudChecking(false);
    }
  }, [backendBase, buildShareUrl, origin, report]);

  useEffect(() => {
    if (loading) return;
    if (!report || origin === "share" || !backendBase) {
      setCloudAudit(null);
      setCloudChecking(false);
      return;
    }
    void refreshCloud();
  }, [backendBase, loading, origin, refreshCloud, report]);

  const handleSync = useCallback(async () => {
    if (!backendBase || !report || syncing) return;
    setSyncing(true);
    setActionError(null);
    setCloudError(null);
    try {
      const workspaceId = getOrCreateWorkspaceId();
      await connectWorkspace(backendBase, workspaceId);
      await recordAudit(backendBase, workspaceId, report);
      if (!localSaved) {
        await putLocalAudit(report);
        setLocalSaved(true);
      }
      await refreshCloud();
      setFlash("Saved to the workspace. You can now add annotations and create share links.");
    } catch (cause) {
      setCloudError(errorMessage(cause, "The report could not be saved to the workspace."));
    } finally {
      setSyncing(false);
    }
  }, [backendBase, localSaved, refreshCloud, report, syncing]);

  const handleShare = useCallback(
    async (rotate: boolean) => {
      if (!backendBase || !report || sharing) return;
      setSharing(true);
      setActionError(null);
      setCopiedShare(false);
      try {
        const workspaceId = getOrCreateWorkspaceId();
        const result: ShareResult = await shareAudit(backendBase, workspaceId, report.id, rotate);
        setShareInfo({
          token: result.token,
          url: buildShareUrl(result.token),
          expiresAt: result.expiresAt,
          createdAt: result.createdAt,
        });
        if (consentAllowsAnalytics()) void trackAnonymousEvent(backendBase, "share_created");
      } catch (cause) {
        setActionError(errorMessage(cause, "The share link could not be created."));
      } finally {
        setSharing(false);
      }
    },
    [backendBase, buildShareUrl, report, sharing],
  );

  const handleCopyShare = useCallback(async () => {
    if (!shareInfo) return;
    try {
      await navigator.clipboard.writeText(shareInfo.url);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      setActionError("Clipboard access was blocked. Select the link and copy it manually.");
    }
  }, [shareInfo]);

  const handleCopyMarkdown = useCallback(async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(renderMarkdownReport(report));
      setCopiedMarkdown(true);
      window.setTimeout(() => setCopiedMarkdown(false), 2000);
    } catch {
      setActionError("Clipboard access was blocked. Use Export Markdown instead.");
    }
  }, [report]);

  const handleAddAnnotation = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!backendBase || !report || annotationBusy) return;
      const author = annotationAuthor.trim();
      const body = annotationBody.trim();
      if (!author) {
        setAnnotationError("Add your name so teammates know who wrote the note.");
        return;
      }
      if (!body) {
        setAnnotationError("Write a note before adding it.");
        return;
      }
      setAnnotationBusy(true);
      setAnnotationError(null);
      try {
        const workspaceId = getOrCreateWorkspaceId();
        const created = await createAnnotation(backendBase, {
          workspaceId,
          auditId: report.id,
          checkId: annotationCheckId || null,
          author,
          body,
        });
        setAnnotations((current) => [...current, created]);
        setAnnotationBody("");
        writeJsonSetting(AUTHOR_STORAGE_KEY, author);
      } catch (cause) {
        setAnnotationError(errorMessage(cause, "The annotation could not be saved."));
      } finally {
        setAnnotationBusy(false);
      }
    },
    [annotationAuthor, annotationBody, annotationBusy, annotationCheckId, backendBase, report],
  );

  const handleToggleAnnotation = useCallback(
    async (annotation: Annotation) => {
      if (!backendBase || !report || annotationUpdatingId) return;
      setAnnotationUpdatingId(annotation.id);
      setAnnotationError(null);
      try {
        const workspaceId = getOrCreateWorkspaceId();
        const updated = await updateAnnotation(backendBase, {
          workspaceId,
          auditId: report.id,
          id: annotation.id,
          resolved: !annotation.resolved,
        });
        setAnnotations((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      } catch (cause) {
        setAnnotationError(errorMessage(cause, "The annotation could not be updated."));
      } finally {
        setAnnotationUpdatingId(null);
      }
    },
    [annotationUpdatingId, backendBase, report],
  );

  const handleDeleteAnnotation = useCallback(
    async (annotation: Annotation) => {
      if (!backendBase || !report || annotationUpdatingId) return;
      const confirmed = window.confirm("Delete this annotation from the workspace?");
      if (!confirmed) return;
      setAnnotationUpdatingId(annotation.id);
      setAnnotationError(null);
      try {
        const workspaceId = getOrCreateWorkspaceId();
        await removeAnnotation(backendBase, { workspaceId, auditId: report.id, id: annotation.id });
        setAnnotations((current) => current.filter((row) => row.id !== annotation.id));
      } catch (cause) {
        setAnnotationError(errorMessage(cause, "The annotation could not be deleted."));
      } finally {
        setAnnotationUpdatingId(null);
      }
    },
    [annotationUpdatingId, backendBase, report],
  );

  const handleAiSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!report || aiBusy) return;
      setAiError(null);
      if (!aiConsent) {
        setAiError("Confirm the consent checkbox before sending the non-PII payload.");
        return;
      }
      const endpoint = aiEndpoint.trim();
      const model = aiModel.trim();
      if (!endpoint || !model) {
        setAiError("An endpoint and model name are required.");
        return;
      }
      setAiBusy(true);
      try {
        saveAiConfig({ provider: aiProvider, endpoint, model });
        saveAiKey(aiKey.trim());
        const config: AiReviewConfig = {
          provider: aiProvider,
          endpoint,
          model,
          apiKey: aiKey.trim() || undefined,
        };
        const review = await requestAiReview(report, config);
        const updated: AuditReport = { ...report, aiReview: review };
        setReport(updated);
        await putLocalAudit(updated);
        setLocalSaved(true);
        if (backendBase && cloudAudit) {
          try {
            const workspaceId = getOrCreateWorkspaceId();
            const result = await recordAudit(backendBase, workspaceId, updated);
            setCloudAudit(result.audit);
            setUsage(result.usage);
          } catch (cause) {
            setActionError(`AI review saved locally, but workspace sync failed: ${errorMessage(cause, "the backend rejected the update.")}`);
          }
        }
        if (consentAllowsAnalytics() && backendBase) {
          void trackAnonymousEvent(backendBase, "ai_review_completed", { provider: review.provider });
        }
        setAiConsent(false);
        setAiOpen(false);
        setFlash("AI review generated, saved locally and attached to this report.");
      } catch (cause) {
        setAiError(errorMessage(cause, "The AI review could not be generated."));
      } finally {
        setAiBusy(false);
      }
    },
    [aiBusy, aiConsent, aiEndpoint, aiKey, aiModel, aiProvider, backendBase, cloudAudit, report],
  );

  if (loading) {
    return (
      <ReportFrame>
        <Card tone="tint">
          <Spinner label="Loading report" />
        </Card>
      </ReportFrame>
    );
  }

  if (loadError || !report) {
    return (
      <ReportFrame>
        <Card title="Report unavailable">
          <Callout tone="danger" title="Could not open this report">
            {loadError ?? "The report could not be loaded."}
          </Callout>
          <div className="web-report-error-actions">
            <a className={buttonClassName({ variant: "primary", size: "md" })} href="/app">
              Back to audit workspace
            </a>
            <a className={buttonClassName({ variant: "secondary", size: "md" })} href="/">
              Go to home
            </a>
          </div>
        </Card>
      </ReportFrame>
    );
  }

  const stem = safeFileStem(report);
  const markdown = renderMarkdownReport(report);
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const isSharedView = origin === "share";
  const displayBrand =
    (isSharedView ? whiteLabelName : usage?.workspace.whiteLabelName) ||
    (!isSharedView && cloudAudit && usage?.workspace.whiteLabelName) ||
    "ShopGrade";
  const payloadIssueCount = buildAiReviewPayload(report).issues.length;
  const aiSlot = (
    <div className="web-ai-tool">
      {!aiOpen ? (
        <div className="web-ai-tool__bar">
          <p>
            {report.aiReview
              ? "Want a fresh take? Regenerating replaces the attached review and sends the same non-PII payload again."
              : `Review this report with a local Ollama model or any OpenAI-compatible endpoint. Only ${payloadIssueCount} non-PII findings, scores and the redacted URL are sent, and only after you consent.`}
          </p>
          <Button
            variant={report.aiReview ? "secondary" : "accent"}
            size="md"
            onClick={() => {
              setAiOpen(true);
              setAiError(null);
            }}
          >
            <IconSpark aria-hidden="true" /> {report.aiReview ? "Regenerate AI review" : "Generate AI review"}
          </Button>
        </div>
      ) : (
        <form className="web-ai-form" onSubmit={(event) => void handleAiSubmit(event)}>
          <div className="web-ai-form__grid">
            <Field label="Provider" htmlFor="ai-provider">
              <SelectInput
                id="ai-provider"
                value={aiProvider}
                onChange={(event) => setAiProvider(event.target.value === "openai" ? "openai" : "ollama")}
                disabled={aiBusy}
              >
                <option value="ollama">Ollama (local)</option>
                <option value="openai">OpenAI-compatible endpoint</option>
              </SelectInput>
            </Field>
            <Field label="Model" htmlFor="ai-model">
              <TextInput
                id="ai-model"
                value={aiModel}
                onChange={(event) => setAiModel(event.target.value)}
                placeholder={aiProvider === "ollama" ? "llama3.1:8b" : "gpt-4o-mini"}
                disabled={aiBusy}
              />
            </Field>
          </div>
          <Field
            label="Endpoint"
            htmlFor="ai-endpoint"
            hint={
              aiProvider === "ollama"
                ? "Ollama base URL, for example http://localhost:11434. For browser calls, allow this origin with OLLAMA_ORIGINS."
                : "Base URL or /v1 path, for example https://api.openai.com/v1. The endpoint must allow browser CORS requests."
            }
          >
            <TextInput
              id="ai-endpoint"
              type="url"
              value={aiEndpoint}
              onChange={(event) => setAiEndpoint(event.target.value)}
              disabled={aiBusy}
            />
          </Field>
          <Field
            label="API key (optional, kept in this tab only)"
            htmlFor="ai-key"
            hint="Stored in sessionStorage for this tab. It is never written into the report or synced to a workspace."
          >
            <TextInput
              id="ai-key"
              type="password"
              autoComplete="off"
              value={aiKey}
              onChange={(event) => setAiKey(event.target.value)}
              placeholder="Not needed for local Ollama"
              disabled={aiBusy}
            />
          </Field>
          <label className="web-checkbox">
            <input
              type="checkbox"
              checked={aiConsent}
              onChange={(event) => setAiConsent(event.target.checked)}
              disabled={aiBusy}
            />
            <span>
              I consent to sending the non-PII audit payload ({payloadIssueCount} findings, scores, Shopify detection, redacted URL,
              prompt version) to this endpoint. No HTML, page copy, images or shopper data is included.
            </span>
          </label>
          {aiError ? (
            <Callout tone="danger" title="AI review failed">
              {aiError}
            </Callout>
          ) : null}
          <div className="web-ai-form__actions">
            <Button
              type="submit"
              variant="accent"
              size="md"
              loading={aiBusy}
              loadingLabel="Generating review"
              disabled={!aiConsent || aiBusy}
            >
              Generate review
            </Button>
            <Button
              variant="ghost"
              size="md"
              disabled={aiBusy}
              onClick={() => {
                setAiOpen(false);
                setAiError(null);
              }}
            >
              Cancel
            </Button>
          </div>
          <p className="web-form-note">
            The API key is never included in reports, exports or workspace sync. Clearing this tab forgets the key. Public AI endpoints
            may log requests under their own terms; use Ollama if the findings should stay on your machine.
          </p>
        </form>
      )}
    </div>
  );

  return (
    <div className="sg-scope web-page web-report-page">
      <header className="web-appbar web-no-print">
        <div className="web-appbar__inner">
          <a href="/" className="web-nav__brand" aria-label="ShopGrade home">
            <Logo />
          </a>
          <div className="web-appbar__right">
            <a className={buttonClassName({ variant: "ghost", size: "sm" })} href="/app">
              Back to app
            </a>
            <Badge tone={isSharedView ? "brand" : "lime"} dot>
              {isSharedView ? "Shared report" : "Local-first report"}
            </Badge>
          </div>
        </div>
      </header>

      <main className="web-container web-report-container">
        <div className="web-report-toolbar web-no-print">
          <div className="web-report-toolbar__left">
            <a className={buttonClassName({ variant: "ghost", size: "sm" })} href="/app">
              ← Audit workspace
            </a>
            {localSaved ? <Badge tone="neutral">Local copy saved</Badge> : null}
            {cloudAudit ? <Badge tone="pass" dot>Synced to workspace</Badge> : null}
          </div>
          <div className="web-report-toolbar__actions">
            <Button variant="secondary" size="sm" onClick={() => void handleCopyMarkdown()}>
              {copiedMarkdown ? "Copied Markdown" : "Copy Markdown"}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => downloadFile(`${stem}.md`, markdown, "text/markdown;charset=utf-8")}>
              Export Markdown
            </Button>
            <Button variant="primary" size="sm" onClick={() => downloadFile(`${stem}.json`, json, "application/json")}>
              Export JSON
            </Button>
            <Button variant="ghost" size="sm" onClick={() => window.print()}>
              Print / PDF
            </Button>
          </div>
        </div>

        {flash ? (
          <div className="web-report-flash web-no-print">
            <Callout tone="success">{flash}</Callout>
          </div>
        ) : null}
        {actionError ? (
          <div className="web-report-flash web-no-print">
            <Callout tone="warn" title="Action needed">
              {actionError}
            </Callout>
          </div>
        ) : null}

        <div className="web-report-layout">
          <div className="web-report-card">
            <ReportView report={report} brandName={displayBrand} showBranding aiReviewSlot={aiSlot} />
          </div>

          <aside className="web-report-side web-no-print" aria-label="Report actions and workspace tools">
            {isSharedView ? (
              <Card tone="tint" title="Shared report" description="Read-only link served by the workspace backend.">
                {whiteLabelName ? (
                  <p className="web-side-text">
                    Prepared by <strong>{whiteLabelName}</strong>.
                  </p>
                ) : null}
                {shareMeta ? (
                  <dl className="web-side-meta">
                    <div>
                      <dt>Shared</dt>
                      <dd>{formatAuditDate(shareMeta.sharedAt)}</dd>
                    </div>
                    <div>
                      <dt>Expires</dt>
                      <dd>{formatAuditDate(shareMeta.expiresAt)}</dd>
                    </div>
                  </dl>
                ) : null}
                <Callout tone="info" title="Annotations stay private">
                  Team annotations are visible inside the workspace only. This link returns the report and optional white-label name.
                </Callout>
                <a className={buttonClassName({ variant: "accent", size: "md", block: true })} href="/app">
                  Run your own storefront audit
                </a>
              </Card>
            ) : (
              <Card
                title="Workspace tools"
                description="Sync this report, collect team annotations and create an expiring share link."
              >
                {!backendBase ? (
                  <>
                    <Callout tone="info" title="Local-only mode">
                      This report lives in this browser. Connect a backend in the audit workspace to sync reports, add annotations and
                      create share links.
                    </Callout>
                    <div className="web-side-actions">
                      <a className={buttonClassName({ variant: "secondary", size: "sm", block: true })} href="/app?panel=workspace">
                        Connect a backend
                      </a>
                    </div>
                  </>
                ) : cloudError ? (
                  <Callout tone="warn" title="Workspace unavailable">
                    {cloudError}{" "}
                    <button type="button" className="web-link-button" onClick={() => void refreshCloud()}>
                      Retry
                    </button>
                  </Callout>
                ) : cloudChecking && !usage && !cloudAudit ? (
                  <Spinner label="Checking workspace sync" />
                ) : !cloudAudit ? (
                  <>
                    <Callout tone="info" title="Not synced to a workspace yet">
                      Save this report JSON (never raw HTML) to your workspace to unlock annotations and share links. Local storage stays
                      untouched.
                    </Callout>
                    <div className="web-side-actions">
                      <Button
                        variant="primary"
                        size="md"
                        block
                        loading={syncing}
                        loadingLabel="Saving to workspace"
                        onClick={() => void handleSync()}
                      >
                        Save to workspace
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="web-synced-line">
                      <Badge tone="pass" dot>
                        Synced
                      </Badge>
                      <span>
                        {usage ? `${usage.plan === "agency" ? "Agency" : usage.plan === "pro" ? "Pro" : "Free"} plan · ` : ""}
                        report {report.id}
                      </span>
                    </div>

                    <div className="web-tool-block">
                      <div className="web-tool-block__head">
                        <h3>Share link</h3>
                        {shareInfo ? <Badge tone="brand">Public to link holders</Badge> : null}
                      </div>
                      {shareInfo ? (
                        <div className="web-share-box">
                          <TextInput
                            readOnly
                            value={shareInfo.url}
                            aria-label="Share link"
                            onFocus={(event) => event.currentTarget.select()}
                          />
                          <div className="web-share-box__actions">
                            <Button variant="primary" size="sm" onClick={() => void handleCopyShare()}>
                              {copiedShare ? "Copied" : "Copy link"}
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={sharing}
                              loadingLabel="Rotating"
                              onClick={() => void handleShare(true)}
                            >
                              Rotate token
                            </Button>
                          </div>
                          <p className="web-form-note">
                            {shareInfo.expiresAt
                              ? `Expires ${formatAuditDate(shareInfo.expiresAt)}.`
                              : "Expires according to your workspace plan."}{" "}
                            Rotating invalidates the previous link immediately. Annotations are never included.
                          </p>
                        </div>
                      ) : (
                        <>
                          <p className="web-side-text">
                            Create a read-only report link. Expiry is set by your plan: 30 days on Free, 90 on Pro, 365 on Agency.
                            {usage?.plan === "agency" && usage.workspace.whiteLabelName
                              ? ` Shared reports use the white-label name “${usage.workspace.whiteLabelName}”.`
                              : ""}
                          </p>
                          <Button
                            variant="secondary"
                            size="sm"
                            block
                            loading={sharing}
                            loadingLabel="Creating link"
                            onClick={() => void handleShare(false)}
                          >
                            Create share link
                          </Button>
                        </>
                      )}
                    </div>

                    <div className="web-tool-block">
                      <div className="web-tool-block__head">
                        <h3>Annotations</h3>
                        <Badge tone="neutral">
                          {annotations.length} {annotations.length === 1 ? "note" : "notes"}
                        </Badge>
                      </div>
                      {annotationsLoading ? (
                        <Spinner label="Loading annotations" />
                      ) : annotations.length === 0 ? (
                        <p className="web-side-text">No notes yet. Add context, assign follow-ups or mark a check as resolved.</p>
                      ) : (
                        <ul className="web-annotations">
                          {annotations.map((annotation) => (
                            <li
                              key={annotation.id}
                              className={cn("web-annotation", annotation.resolved && "web-annotation--resolved")}
                            >
                              <div className="web-annotation__head">
                                <strong>{annotation.author}</strong>
                                <span>
                                  {formatAuditDate(annotation.createdAt)} ·{" "}
                                  {annotation.checkId
                                    ? report.checks.find((check) => check.id === annotation.checkId)?.title ?? annotation.checkId
                                    : "General note"}
                                </span>
                              </div>
                              <p>{annotation.body}</p>
                              <div className="web-annotation__actions">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  loading={annotationUpdatingId === annotation.id}
                                  loadingLabel="Updating"
                                  onClick={() => void handleToggleAnnotation(annotation)}
                                >
                                  {annotation.resolved ? "Reopen" : "Mark resolved"}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Delete annotation by ${annotation.author}`}
                                  onClick={() => void handleDeleteAnnotation(annotation)}
                                >
                                  <IconTrash aria-hidden="true" />
                                </Button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}

                      <form className="web-annotation-form" onSubmit={(event) => void handleAddAnnotation(event)}>
                        <Field label="Your name" htmlFor="annotation-author">
                          <TextInput
                            id="annotation-author"
                            value={annotationAuthor}
                            maxLength={60}
                            placeholder="Alex from Northwind"
                            onChange={(event) => setAnnotationAuthor(event.target.value)}
                            disabled={annotationBusy}
                          />
                        </Field>
                        <Field label="Related check" htmlFor="annotation-check">
                          <SelectInput
                            id="annotation-check"
                            value={annotationCheckId}
                            onChange={(event) => setAnnotationCheckId(event.target.value)}
                            disabled={annotationBusy}
                          >
                            <option value="">General note</option>
                            {report.checks.map((check) => (
                              <option key={check.id} value={check.id}>
                                {check.title}
                              </option>
                            ))}
                          </SelectInput>
                        </Field>
                        <Field label="Annotation" htmlFor="annotation-body">
                          <TextArea
                            id="annotation-body"
                            rows={3}
                            maxLength={1000}
                            placeholder="Add context, an owner or a follow-up task."
                            value={annotationBody}
                            onChange={(event) => setAnnotationBody(event.target.value)}
                            disabled={annotationBusy}
                          />
                        </Field>
                        {annotationError ? (
                          <Callout tone="danger" title="Annotation not saved">
                            {annotationError}
                          </Callout>
                        ) : null}
                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          block
                          loading={annotationBusy}
                          loadingLabel="Adding note"
                          disabled={annotationBusy || !annotationBody.trim() || !annotationAuthor.trim()}
                        >
                          Add annotation
                        </Button>
                        <p className="web-form-note">
                          Notes are stored in the workspace backend (limit 100 per report) and are not returned by the public share
                          endpoint.
                        </p>
                      </form>
                    </div>
                  </>
                )}
              </Card>
            )}

            <Card tone="tint" title="About this score">
              <p className="web-side-text">
                ShopGrade weights performance 25%, SEO 20%, content and links 15%, accessibility 15%, Shopify hygiene 15% and trust 10%. Skipped checks are excluded and the weights
                are renormalized, so a snapshot without field metrics is not penalized for missing data. Confidence shows how much check
                weight was actually evaluated.
              </p>
              <div className="web-privacy-links">
                <a href="/privacy">Privacy policy</a>
                <a href="/terms">Terms of service</a>
              </div>
            </Card>
          </aside>
        </div>

        <div className="web-report-footer web-no-print">
          <Button variant="ghost" size="sm" onClick={() => navigate("/app")}>
            ← Back to audit workspace
          </Button>
          <span>ShopGrade reports are point-in-time snapshots and not a guarantee of rankings, revenue or compliance.</span>
        </div>
      </main>
    </div>
  );
}
