import type { AuditMode, AuditReport, Grade } from "@shopgrade/core";

const DB_NAME = "shopgrade-web";
const DB_VERSION = 1;
const AUDITS_STORE = "audits";
const FALLBACK_KEY = "shopgrade:fallback:audits";

export interface StoredAuditRecord {
  id: string;
  report: AuditReport;
  savedAt: string;
  updatedAt: string;
}

export interface LocalAuditSummary {
  id: string;
  url: string | null;
  host: string | null;
  mode: AuditMode;
  overall: number;
  grade: Grade;
  confidence: number;
  auditedAt: string;
  savedAt: string;
  topFinding: string | null;
  hasAiReview: boolean;
  source: "local";
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(AUDITS_STORE)) {
        const store = db.createObjectStore(AUDITS_STORE, { keyPath: "id" });
        store.createIndex("auditedAt", "report.auditedAt", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local audit storage."));
    request.onblocked = () => reject(new Error("Local audit storage is blocked by another tab."));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Local storage request failed."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Local storage transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Local storage transaction was aborted."));
  });
}

function readFallback(): StoredAuditRecord[] {
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredAuditRecord[]) : [];
  } catch {
    return [];
  }
}

function writeFallback(records: StoredAuditRecord[]): void {
  window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(records));
}

export function summarizeAudit(report: AuditReport, savedAt: string): LocalAuditSummary {
  const actionable = report.checks.find((check) => check.status === "fail");
  const warning = report.checks.find((check) => check.status === "warn");
  return {
    id: report.id,
    url: report.url,
    host: report.host,
    mode: report.mode,
    overall: report.score.overall,
    grade: report.score.grade,
    confidence: report.score.confidence,
    auditedAt: report.auditedAt,
    savedAt,
    topFinding: actionable?.title ?? warning?.title ?? null,
    hasAiReview: Boolean(report.aiReview),
    source: "local",
  };
}

export async function listLocalAudits(): Promise<LocalAuditSummary[]> {
  let records: StoredAuditRecord[];
  if (!hasIndexedDb()) {
    records = readFallback();
  } else {
    const db = await openDatabase();
    try {
      const transaction = db.transaction(AUDITS_STORE, "readonly");
      records = await requestResult(transaction.objectStore(AUDITS_STORE).getAll());
    } finally {
      db.close();
    }
  }
  return records
    .filter((record) => record && record.report && typeof record.id === "string")
    .map((record) => summarizeAudit(record.report, record.savedAt))
    .sort((a, b) => new Date(b.auditedAt).getTime() - new Date(a.auditedAt).getTime() || b.id.localeCompare(a.id));
}

export async function getLocalAudit(id: string): Promise<StoredAuditRecord | null> {
  if (!hasIndexedDb()) {
    return readFallback().find((record) => record.id === id) ?? null;
  }
  const db = await openDatabase();
  try {
    const transaction = db.transaction(AUDITS_STORE, "readonly");
    const record = await requestResult(transaction.objectStore(AUDITS_STORE).get(id));
    return (record as StoredAuditRecord | undefined) ?? null;
  } finally {
    db.close();
  }
}

export async function putLocalAudit(report: AuditReport, savedAt: string = new Date().toISOString()): Promise<StoredAuditRecord> {
  const existing = await getLocalAudit(report.id);
  const record: StoredAuditRecord = {
    id: report.id,
    report,
    savedAt: existing?.savedAt ?? savedAt,
    updatedAt: savedAt,
  };
  if (!hasIndexedDb()) {
    const records = readFallback().filter((row) => row.id !== report.id);
    writeFallback([record, ...records].slice(0, 100));
    return record;
  }
  const db = await openDatabase();
  try {
    const transaction = db.transaction(AUDITS_STORE, "readwrite");
    transaction.objectStore(AUDITS_STORE).put(record);
    await transactionDone(transaction);
    return record;
  } finally {
    db.close();
  }
}

export async function deleteLocalAudit(id: string): Promise<boolean> {
  const existing = await getLocalAudit(id);
  if (!existing) return false;
  if (!hasIndexedDb()) {
    writeFallback(readFallback().filter((row) => row.id !== id));
    return true;
  }
  const db = await openDatabase();
  try {
    const transaction = db.transaction(AUDITS_STORE, "readwrite");
    transaction.objectStore(AUDITS_STORE).delete(id);
    await transactionDone(transaction);
    return true;
  } finally {
    db.close();
  }
}

export async function clearLocalAudits(): Promise<number> {
  const existing = await listLocalAudits();
  if (!hasIndexedDb()) {
    writeFallback([]);
    return existing.length;
  }
  const db = await openDatabase();
  try {
    const transaction = db.transaction(AUDITS_STORE, "readwrite");
    transaction.objectStore(AUDITS_STORE).clear();
    await transactionDone(transaction);
    return existing.length;
  } finally {
    db.close();
  }
}

export function readConsent(): { analytics: boolean; decidedAt: string; version: number } | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { analytics?: unknown; decidedAt?: unknown; version?: unknown };
    if (typeof parsed.analytics !== "boolean" || typeof parsed.decidedAt !== "string") return null;
    return { analytics: parsed.analytics, decidedAt: parsed.decidedAt, version: typeof parsed.version === "number" ? parsed.version : 1 };
  } catch {
    return null;
  }
}

export const CONSENT_KEY = "shopgrade:consent:v1";

export function writeConsent(analytics: boolean): void {
  const value = { analytics, decidedAt: new Date().toISOString(), version: 1 };
  window.localStorage.setItem(CONSENT_KEY, JSON.stringify(value));
}

export function consentAllowsAnalytics(): boolean {
  return readConsent()?.analytics === true;
}

export function readJsonSetting<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJsonSetting(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable in private browsing; the in-memory state still works.
  }
}

export function readFlash(): string | null {
  try {
    const raw = window.sessionStorage.getItem("shopgrade:flash");
    if (raw) window.sessionStorage.removeItem("shopgrade:flash");
    return raw;
  } catch {
    return null;
  }
}

export function writeFlash(message: string): void {
  try {
    window.sessionStorage.setItem("shopgrade:flash", message);
  } catch {
    // Ignore session storage failures.
  }
}
