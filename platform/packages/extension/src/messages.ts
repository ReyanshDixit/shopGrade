import type { MutationSummary, RuntimeProbe } from "@shopgrade/core";
import type { StoredAuditSummary } from "./storage";

export const MSG_COLLECT = "SHOPGRADE_COLLECT";
export const MSG_RUN_AUDIT = "SHOPGRADE_RUN_AUDIT";
export const MAX_COLLECTED_HTML_BYTES = 5 * 1024 * 1024;

export type CollectorErrorCode = "PAGE_TOO_LARGE" | "NO_DOCUMENT" | "COLLECT_FAILED";
export type AuditErrorCode = "AUDIT_FAILED" | CollectorErrorCode | "UNSUPPORTED_PAGE";

export interface CollectSnapshotRequest {
  type: typeof MSG_COLLECT;
}

export interface CollectedSnapshot {
  ok: true;
  html: string;
  url: string;
  title: string;
  probe: RuntimeProbe;
  mutations: MutationSummary;
  collectedAt: string;
}

export interface ErrorResponse<Code extends string = string> {
  ok: false;
  code: Code;
  message: string;
}

export type CollectResponse = CollectedSnapshot | ErrorResponse<CollectorErrorCode>;
export type SnapshotReadResponse = CollectResponse | ErrorResponse<"UNSUPPORTED_PAGE">;

export interface RunAuditRequest {
  type: typeof MSG_RUN_AUDIT;
  tabId: number;
}

export interface RunAuditSuccess {
  ok: true;
  summary: StoredAuditSummary;
}

export type RunAuditResponse = RunAuditSuccess | ErrorResponse<AuditErrorCode>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isCollectResponse(value: unknown): value is CollectResponse {
  if (!isRecord(value) || typeof value.ok !== "boolean") return false;
  if (value.ok === false) return typeof value.code === "string" && typeof value.message === "string";
  return (
    typeof value.html === "string" &&
    typeof value.url === "string" &&
    typeof value.title === "string" &&
    isRecord(value.probe) &&
    isRecord(value.mutations) &&
    typeof value.collectedAt === "string"
  );
}

export function isRunAuditRequest(value: unknown): value is RunAuditRequest {
  return isRecord(value) && value.type === MSG_RUN_AUDIT && typeof value.tabId === "number" && Number.isInteger(value.tabId) && value.tabId >= 0;
}

export function isRunAuditResponse(value: unknown): value is RunAuditResponse {
  if (!isRecord(value) || typeof value.ok !== "boolean") return false;
  if (value.ok === false) return typeof value.code === "string" && typeof value.message === "string";
  return isRecord(value.summary) && typeof value.summary.id === "string";
}

export function isCollectRequest(value: unknown): value is CollectSnapshotRequest {
  return isRecord(value) && value.type === MSG_COLLECT;
}
