import type { AiProvider, AuditReport, WorkspacePlan } from "@shopgrade/core";

export const BACKEND_STORAGE_KEY = "shopgrade:backend:v1";
export const WORKSPACE_STORAGE_KEY = "shopgrade:workspace:v1";
export const SYNC_STORAGE_KEY = "shopgrade:sync:v1";
export const AI_CONFIG_STORAGE_KEY = "shopgrade:ai-config:v1";
export const AI_KEY_SESSION_KEY = "shopgrade:ai-key:v1";
export const AUTHOR_STORAGE_KEY = "shopgrade:author:v1";

export type PlanId = WorkspacePlan["id"];

export interface BackendWorkspace {
  id: string;
  name: string;
  plan: PlanId;
  createdAt: string;
  billingCustomerId: string | null;
  stripeSubscriptionId: string | null;
  whiteLabelName: string | null;
}

export interface UsageSummary {
  workspace: BackendWorkspace;
  period: string;
  plan: PlanId;
  auditsUsed: number;
  auditsLimit: number;
  auditsRemaining: number;
  aiReviewsUsed: number;
  aiReviewsLimit: number;
  aiReviewsRemaining: number;
}

export interface BackendHealth {
  ok: boolean;
  service: string;
  version: string;
  time: string;
  repository: "postgres" | "memory";
  billing: "mock" | "stripe";
  aiConfigured: boolean;
}

export interface ProxyFetchResult {
  url: string;
  requestedUrl: string;
  status: number;
  html: string;
  headers: Record<string, string>;
  bytes: number;
  elapsedMs: number;
  redirects: number;
}

export interface CloudAuditRecord {
  id: string;
  workspaceId: string;
  report: AuditReport;
  label: string | null;
  createdAt: string;
  updatedAt: string;
  shareToken: string | null;
  sharedAt: string | null;
}

export interface CloudAuditListItem {
  id: string;
  workspaceId: string;
  url: string | null;
  host: string | null;
  label: string | null;
  mode: AuditReport["mode"];
  overall: number;
  grade: AuditReport["score"]["grade"];
  confidence: number;
  auditedAt: string;
  createdAt: string;
  updatedAt: string;
  shared: boolean;
}

export interface RecordAuditResponse {
  audit: CloudAuditRecord;
  usage: UsageSummary;
  counted: boolean;
}

export interface ShareResult {
  token: string;
  path: string;
  createdAt: string;
  expiresAt: string;
  rotated: boolean;
}

export interface SharedReportResponse {
  report: AuditReport;
  whiteLabelName: string | null;
  sharedAt: string;
  expiresAt: string;
}

export interface Annotation {
  id: string;
  workspaceId: string;
  auditId: string;
  checkId: string | null;
  author: string;
  body: string;
  resolved: boolean;
  createdAt: string;
}

export interface BillingPlan extends WorkspacePlan {
  aiReviewLimitPerMonth: number;
  shareExpiryDays: number;
}

export interface BillingPlansResponse {
  provider: "mock" | "stripe";
  plans: BillingPlan[];
}

export interface CheckoutResult {
  url: string;
  provider: "mock" | "stripe";
  plan: PlanId;
  mode: "mock" | "subscription";
}

export class BackendError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = "REQUEST_FAILED", status = 0) {
    super(message);
    this.name = "BackendError";
    this.code = code;
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeBackendUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Backend URL must be a valid http:// or https:// URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Backend URL must use http:// or https://.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Backend URL must not contain credentials.");
  }
  const path = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.protocol}//${parsed.host}${path}`;
}

function queryFromHash(): URLSearchParams {
  if (typeof window === "undefined") return new URLSearchParams();
  const raw = window.location.hash.replace(/^#/, "");
  const index = raw.indexOf("?");
  return new URLSearchParams(index === -1 ? "" : raw.slice(index + 1));
}

export function resolveBackendBase(): string {
  if (typeof window === "undefined") return "";
  const searchParams = new URLSearchParams(window.location.search);
  if (searchParams.has("backend")) {
    const raw = searchParams.get("backend") ?? "";
    try {
      return normalizeBackendUrl(raw);
    } catch {
      return "";
    }
  }
  const hashParams = queryFromHash();
  if (hashParams.has("backend")) {
    const raw = hashParams.get("backend") ?? "";
    try {
      const normalized = normalizeBackendUrl(raw);
      if (normalized) window.localStorage.setItem(BACKEND_STORAGE_KEY, normalized);
      return normalized;
    } catch {
      return "";
    }
  }
  try {
    const stored = window.localStorage.getItem(BACKEND_STORAGE_KEY);
    if (stored) return normalizeBackendUrl(stored);
  } catch {
    // Fall through to the build-time default.
  }
  const envValue = import.meta.env.VITE_BACKEND_URL;
  if (typeof envValue === "string" && envValue.trim()) {
    try {
      return normalizeBackendUrl(envValue);
    } catch {
      return "";
    }
  }
  return "";
}

export function persistBackendBase(base: string): void {
  const normalized = normalizeBackendUrl(base);
  if (normalized) window.localStorage.setItem(BACKEND_STORAGE_KEY, normalized);
  else window.localStorage.removeItem(BACKEND_STORAGE_KEY);
}

export function getOrCreateWorkspaceId(): string {
  try {
    const existing = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
  } catch {
    // Generate below.
  }
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
  const id = `ws_${random.slice(0, 20)}`;
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, id);
  } catch {
    // Ignore storage failures.
  }
  return id;
}

export function isSyncEnabled(): boolean {
  try {
    const stored = window.localStorage.getItem(SYNC_STORAGE_KEY);
    return stored === null ? true : stored === "1";
  } catch {
    return true;
  }
}

export function setSyncEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SYNC_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage failures.
  }
}

export interface AiDraftConfig {
  provider: AiProvider;
  endpoint: string;
  model: string;
}

export function readAiConfig(): AiDraftConfig {
  const fallback: AiDraftConfig = { provider: "ollama", endpoint: "http://localhost:11434", model: "llama3.1:8b" };
  try {
    const raw = window.localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AiDraftConfig>;
    return {
      provider: parsed.provider === "openai" ? "openai" : "ollama",
      endpoint: typeof parsed.endpoint === "string" && parsed.endpoint ? parsed.endpoint : fallback.endpoint,
      model: typeof parsed.model === "string" && parsed.model ? parsed.model : fallback.model,
    };
  } catch {
    return fallback;
  }
}

export function saveAiConfig(config: AiDraftConfig): void {
  window.localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(config));
}

export function readAiKey(): string {
  try {
    return window.sessionStorage.getItem(AI_KEY_SESSION_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveAiKey(apiKey: string): void {
  try {
    if (apiKey) window.sessionStorage.setItem(AI_KEY_SESSION_KEY, apiKey);
    else window.sessionStorage.removeItem(AI_KEY_SESSION_KEY);
  } catch {
    // Session storage is optional; the key simply is not persisted.
  }
}

function errorFromPayload(payload: unknown, status: number): BackendError {
  if (isRecord(payload)) {
    const rootError = payload.error;
    if (isRecord(rootError)) {
      const nested = rootError.json;
      const tRpcError = isRecord(nested) && isRecord(nested.error) ? nested.error : rootError;
      const data = isRecord(tRpcError.data) ? tRpcError.data : null;
      const message =
        typeof tRpcError.message === "string" && tRpcError.message
          ? tRpcError.message
          : status === 0
            ? "The backend could not be reached. Check the URL and CORS settings."
            : `Backend request failed with HTTP ${status}.`;
      const code = data && typeof data.code === "string" ? data.code : typeof tRpcError.code === "string" ? tRpcError.code : "REQUEST_FAILED";
      return new BackendError(message, code, status);
    }
    if (typeof payload.message === "string" && payload.message) {
      return new BackendError(payload.message, "REQUEST_FAILED", status);
    }
  }
  return new BackendError(
    status === 0 ? "The backend could not be reached. Check the URL and CORS settings." : `Backend request failed with HTTP ${status}.`,
    "REQUEST_FAILED",
    status,
  );
}

async function backendFetch<T>(
  base: string,
  path: string,
  init: RequestInit = {},
  timeoutMs = 15_000,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let response: Response;
  try {
    response = await fetchImpl(`${base}${path}`, { ...init, signal: controller?.signal });
  } catch (error) {
    if (timer) clearTimeout(timer);
    if (error instanceof Error && error.name === "AbortError") {
      throw new BackendError(`The backend did not respond within ${Math.round(timeoutMs / 1000)} seconds.`, "TIMEOUT", 0);
    }
    throw new BackendError(
      `The backend could not be reached${base ? ` at ${base}` : ""}. Check that it is running and allows this origin (WEB_ORIGIN).`,
      "UNREACHABLE",
      0,
    );
  }
  try {
    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!response.ok) throw errorFromPayload(payload, response.status);
    return payload as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function unwrapTrpcResponse<T>(payload: unknown): T {
  if (isRecord(payload) && isRecord(payload.result) && "data" in payload.result) {
    return payload.result.data as T;
  }
  return payload as T;
}

async function trpcQuery<T>(base: string, procedure: string, input?: unknown, timeoutMs?: number): Promise<T> {
  const query = input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`;
  const payload = await backendFetch<unknown>(
    base,
    `/trpc/${procedure}${query}`,
    { method: "GET", headers: { accept: "application/json" } },
    timeoutMs,
  );
  return unwrapTrpcResponse<T>(payload);
}

async function trpcMutation<T>(base: string, procedure: string, input?: unknown, timeoutMs?: number): Promise<T> {
  const payload = await backendFetch<unknown>(
    base,
    `/trpc/${procedure}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(input ?? {}),
    },
    timeoutMs,
  );
  return unwrapTrpcResponse<T>(payload);
}

export function getBackendHealth(base: string): Promise<BackendHealth> {
  return backendFetch<BackendHealth>(base, "/health", { method: "GET", headers: { accept: "application/json" } }, 8_000);
}

export function ensureWorkspace(base: string, workspaceId: string, name?: string): Promise<BackendWorkspace> {
  return trpcMutation<BackendWorkspace>(base, "workspace.ensure", name ? { workspaceId, name } : { workspaceId });
}

export function getWorkspaceUsage(base: string, workspaceId: string): Promise<UsageSummary> {
  return trpcQuery<UsageSummary>(base, "workspace.usage", { workspaceId });
}

export async function connectWorkspace(base: string, workspaceId: string, name?: string): Promise<UsageSummary> {
  await ensureWorkspace(base, workspaceId, name);
  return getWorkspaceUsage(base, workspaceId);
}

export function renameWorkspace(
  base: string,
  input: { workspaceId: string; name?: string; whiteLabelName?: string | null },
): Promise<BackendWorkspace> {
  return trpcMutation<BackendWorkspace>(base, "workspace.rename", input);
}

export function recordAudit(base: string, workspaceId: string, report: AuditReport, label?: string): Promise<RecordAuditResponse> {
  return trpcMutation<RecordAuditResponse>(base, "audits.record", label ? { workspaceId, report, label } : { workspaceId, report }, 20_000);
}

export function listCloudAudits(base: string, workspaceId: string, limit = 20): Promise<{ audits: CloudAuditListItem[]; total: number }> {
  return trpcQuery<{ audits: CloudAuditListItem[]; total: number }>(base, "audits.list", { workspaceId, limit });
}

export function getCloudAudit(base: string, workspaceId: string, id: string): Promise<CloudAuditRecord | null> {
  return trpcQuery<CloudAuditRecord | null>(base, "audits.get", { workspaceId, id });
}

export function shareAudit(base: string, workspaceId: string, id: string, rotate = false): Promise<ShareResult> {
  return trpcMutation<ShareResult>(base, "audits.share", rotate ? { workspaceId, id, rotate: true } : { workspaceId, id });
}

export function fetchStorefront(base: string, url: string): Promise<ProxyFetchResult> {
  return backendFetch<ProxyFetchResult>(
    base,
    "/api/fetch-store",
    {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ url }),
    },
    25_000,
  );
}

export function getSharedReport(base: string, token: string): Promise<SharedReportResponse> {
  return trpcQuery<SharedReportResponse>(base, "share.get", { token });
}

export function listAnnotations(base: string, workspaceId: string, auditId: string): Promise<{ annotations: Annotation[] }> {
  return trpcQuery<{ annotations: Annotation[] }>(base, "annotations.list", { workspaceId, auditId });
}

export function createAnnotation(
  base: string,
  input: { workspaceId: string; auditId: string; checkId?: string | null; author: string; body: string },
): Promise<Annotation> {
  return trpcMutation<Annotation>(base, "annotations.create", input);
}

export function updateAnnotation(
  base: string,
  input: { workspaceId: string; auditId: string; id: string; body?: string; resolved?: boolean },
): Promise<Annotation> {
  return trpcMutation<Annotation>(base, "annotations.update", input);
}

export function removeAnnotation(base: string, input: { workspaceId: string; auditId: string; id: string }): Promise<{ ok: boolean }> {
  return trpcMutation<{ ok: boolean }>(base, "annotations.remove", input);
}

export function getBillingPlans(base: string): Promise<BillingPlansResponse> {
  return trpcQuery<BillingPlansResponse>(base, "billing.plans");
}

export function createCheckout(base: string, workspaceId: string, plan: "pro" | "agency"): Promise<CheckoutResult> {
  return trpcMutation<CheckoutResult>(base, "billing.checkout", { workspaceId, plan });
}

export function createPortal(base: string, workspaceId: string): Promise<{ url: string }> {
  return trpcMutation<{ url: string }>(base, "billing.portal", { workspaceId });
}

export function mockUpgrade(base: string, workspaceId: string, plan: PlanId): Promise<{ workspace: BackendWorkspace }> {
  return backendFetch<{ workspace: BackendWorkspace }>(base, "/api/billing/mock-upgrade", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ workspaceId, plan }),
  });
}

export type AnalyticsEvent = "audit_completed" | "share_created" | "ai_review_completed" | "sync_enabled";

export async function trackAnonymousEvent(
  base: string,
  event: AnalyticsEvent,
  properties: { mode?: string; grade?: string; provider?: string } = {},
): Promise<void> {
  if (!base) return;
  const body: Record<string, string> = { event };
  if (properties.mode) body.mode = properties.mode.slice(0, 20);
  if (properties.grade) body.grade = properties.grade.slice(0, 2);
  if (properties.provider) body.provider = properties.provider.slice(0, 20);
  try {
    await fetch(`${base}/api/analytics/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    });
  } catch {
    // Analytics is strictly best-effort and never blocks the product.
  }
}
