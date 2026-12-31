import { fnv1a, redactUrl, sortChecksForAction, type AuditMode, type AuditReport, type Grade } from "@shopgrade/core";

export const STORAGE_VERSION = 2;
export const META_KEY = "shopgrade:meta";
export const AUDITS_KEY = "shopgrade:audits";
export const REPORT_KEY_PREFIX = "shopgrade:report:";
export const MAX_STORED_AUDITS = 50;

export const LEGACY_AUDIT_ARRAY_KEYS = ["audits", "shopgrade_audits", "sg_history"] as const;
export const LEGACY_LAST_AUDIT_KEYS = ["lastAudit", "shopgrade_last_audit"] as const;
export const LEGACY_ROOT_KEYS = ["score", "overallScore", "url", "pageUrl", "issues"] as const;

export interface StorageAreaLike {
  get(keys: string | string[] | null): Promise<Record<string, unknown>> | Record<string, unknown>;
  set(items: Record<string, unknown>): Promise<void> | void;
  remove(keys: string | string[]): Promise<void> | void;
}

export interface StorageMeta {
  version: number;
  migratedAt: string | null;
  migratedFrom: string | null;
  originalLegacyKeys: string[];
}

export interface StoredAuditSummary {
  id: string;
  url: string | null;
  host: string | null;
  mode: AuditMode;
  overall: number;
  grade: Grade;
  confidence: number;
  auditedAt: string;
  savedAt: string;
  durationMs: number;
  topFinding: string | null;
  hasReport: boolean;
  legacy: boolean;
  domMutationBatches?: number;
}

export interface MigrationResult {
  migrated: boolean;
  fromVersion: string | null;
  imported: number;
  importedWithReport: number;
  legacyKeys: string[];
  totalAudits: number;
}

const VALID_MODES: readonly AuditMode[] = ["live", "snapshot", "extension", "cli", "web"];
const VALID_GRADES: readonly Grade[] = ["A", "B", "C", "D", "F"];
const VALID_CATEGORIES = ["performance", "seo", "content", "accessibility", "shopify", "trust"];
const VALID_STATUS = ["pass", "warn", "fail", "skip"];

export function reportStorageKey(id: string): string {
  return `${REPORT_KEY_PREFIX}${id}`;
}

export function gradeForScore(score: number): Grade {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 65) return "C";
  if (score >= 50) return "D";
  return "F";
}

export function clampScore(value: unknown): number | null {
  const raw = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  return Math.min(100, Math.max(0, Math.round(raw)));
}

export function isAuditableUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
}

function isoTimestamp(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) {
      const ms = value < 1_000_000_000_000 ? value * 1000 : value;
      const date = new Date(ms);
      if (!Number.isNaN(date.getTime()) && date.getFullYear() >= 2000 && date.getFullYear() <= 2200) return date.toISOString();
    }
    if (typeof value === "string" && value.trim() !== "") {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime()) && date.getFullYear() >= 2000 && date.getFullYear() <= 2200) return date.toISOString();
    }
  }
  return null;
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

function topFindingOf(issues: unknown): string | null {
  if (typeof issues === "string" && issues.trim()) return issues.trim().slice(0, 180);
  if (Array.isArray(issues)) {
    for (const issue of issues) {
      if (typeof issue === "string" && issue.trim()) return issue.trim().slice(0, 180);
      if (isRecord(issue)) {
        const label = firstString(issue.title, issue.message, issue.summary, issue.name, issue.id);
        if (label) return label.slice(0, 180);
      }
    }
  }
  if (isRecord(issues)) {
    return firstString(issues.title, issues.message, issues.summary, issues.name);
  }
  return null;
}

function reportTopFinding(report: AuditReport): string | null {
  const actionable = sortChecksForAction(report.checks).find((check) => check.status === "fail" || check.status === "warn");
  return actionable ? actionable.title : null;
}

export function reportToSummary(
  report: AuditReport,
  options: { legacy?: boolean; domMutationBatches?: number; savedAt?: string } = {},
): StoredAuditSummary {
  const summary: StoredAuditSummary = {
    id: report.id,
    url: redactUrl(report.url),
    host: report.host ?? hostOf(redactUrl(report.url)),
    mode: VALID_MODES.includes(report.mode) ? report.mode : "extension",
    overall: clampScore(report.score.overall) ?? 0,
    grade: VALID_GRADES.includes(report.score.grade) ? report.score.grade : gradeForScore(report.score.overall),
    confidence: Math.min(1, Math.max(0, Number.isFinite(report.score.confidence) ? report.score.confidence : 1)),
    auditedAt: report.auditedAt,
    savedAt: options.savedAt ?? new Date().toISOString(),
    durationMs: Math.max(0, Math.round(Number.isFinite(report.durationMs) ? report.durationMs : 0)),
    topFinding: reportTopFinding(report),
    hasReport: true,
    legacy: options.legacy ?? false,
  };
  if (typeof options.domMutationBatches === "number" && Number.isFinite(options.domMutationBatches)) {
    summary.domMutationBatches = Math.max(0, Math.round(options.domMutationBatches));
  }
  return summary;
}

function normalizeLegacyReport(value: unknown): AuditReport | null {
  if (!isRecord(value)) return null;
  const score = value.score;
  if (!isRecord(score) || typeof score.overall !== "number" || !Number.isFinite(score.overall)) return null;
  if (!Array.isArray(value.checks) || value.checks.length === 0) return null;
  const checks = value.checks;
  for (const check of checks) {
    if (!isRecord(check)) return null;
    if (typeof check.id !== "string" || typeof check.title !== "string") return null;
    if (!VALID_STATUS.includes(String(check.status))) return null;
    if (!VALID_CATEGORIES.includes(String(check.category))) return null;
    if (!Array.isArray(check.evidence)) return null;
  }
  if (!Array.isArray(score.categories)) return null;
  if (!isRecord(value.detection)) return null;
  if (!isRecord(value.metrics)) return null;
  if (!isRecord(value.summary)) return null;
  const id = firstString(value.id, value.reportId) ?? `leg_${fnv1a(JSON.stringify(value).slice(0, 200)).toString(36)}`;
  const url = redactUrl(firstString(value.url, value.pageUrl));
  const overall = clampScore(score.overall) ?? 0;
  const gradeValue = typeof score.grade === "string" && VALID_GRADES.includes(score.grade as Grade) ? (score.grade as Grade) : gradeForScore(overall);
  const confidenceRaw = typeof score.confidence === "number" && Number.isFinite(score.confidence) ? score.confidence : 1;
  const modeValue = typeof value.mode === "string" && VALID_MODES.includes(value.mode as AuditMode) ? (value.mode as AuditMode) : "extension";
  const auditedAt = isoTimestamp(value.auditedAt, value.createdAt, value.timestamp) ?? new Date(0).toISOString();
  const report = value as unknown as AuditReport;
  return {
    ...report,
    schemaVersion: typeof value.schemaVersion === "number" ? value.schemaVersion : 1,
    engineVersion: typeof value.engineVersion === "string" ? value.engineVersion : "legacy",
    id,
    url,
    host: firstString(value.host) ?? hostOf(url),
    mode: modeValue,
    auditedAt,
    durationMs: typeof value.durationMs === "number" && Number.isFinite(value.durationMs) ? Math.max(0, value.durationMs) : 0,
    score: {
      ...(score as unknown as AuditReport["score"]),
      overall,
      grade: gradeValue,
      confidence: Math.min(1, Math.max(0, confidenceRaw)),
    },
  };
}

function summaryFromLegacyEntry(entry: Record<string, unknown>, sourceKey: string, index: number, fallbackTime: string): StoredAuditSummary | null {
  const nestedScore = isRecord(entry.score) ? entry.score : null;
  const nestedResult = isRecord(entry.result) ? entry.result : null;
  const overall = clampScore(
    typeof entry.score === "number" ? entry.score : nestedScore?.overall ?? nestedResult?.score ?? nestedResult?.overall ?? entry.overallScore ?? entry.overall,
  );
  if (overall === null) return null;
  const rawUrl = firstString(entry.url, entry.pageUrl, entry.page_url, entry.link, entry.hostname, entry.host);
  const url = redactUrl(rawUrl);
  if (!url && !firstString(entry.host)) return null;
  const auditedAt =
    isoTimestamp(entry.auditedAt, entry.createdAt, entry.created_at, entry.timestamp, entry.date, entry.time, entry.savedAt, entry.updatedAt) ?? fallbackTime;
  const explicitId = firstString(entry.id, entry.auditId, entry.reportId);
  const id = explicitId ?? `leg_${fnv1a(`${sourceKey}|${index}|${url ?? ""}|${auditedAt}|${overall}`).toString(36)}`;
  const gradeValue = typeof entry.grade === "string" && VALID_GRADES.includes(entry.grade as Grade) ? (entry.grade as Grade) : gradeForScore(overall);
  const confidenceRaw = typeof entry.confidence === "number" && Number.isFinite(entry.confidence) ? entry.confidence : 1;
  const modeValue = typeof entry.mode === "string" && VALID_MODES.includes(entry.mode as AuditMode) ? (entry.mode as AuditMode) : "extension";
  return {
    id,
    url,
    host: firstString(entry.host) ?? hostOf(url),
    mode: modeValue,
    overall,
    grade: gradeValue,
    confidence: Math.min(1, Math.max(0, confidenceRaw)),
    auditedAt,
    savedAt: auditedAt,
    durationMs: typeof entry.durationMs === "number" && Number.isFinite(entry.durationMs) ? Math.max(0, Math.round(entry.durationMs)) : 0,
    topFinding: firstString(entry.topFinding) ?? topFindingOf(entry.issues),
    hasReport: false,
    legacy: true,
  };
}

function asMeta(value: unknown): StorageMeta | null {
  if (isRecord(value) && typeof value.version === "number") {
    return {
      version: value.version,
      migratedAt: typeof value.migratedAt === "string" ? value.migratedAt : null,
      migratedFrom: typeof value.migratedFrom === "string" ? value.migratedFrom : value.migratedFrom !== null && value.migratedFrom !== undefined ? String(value.migratedFrom) : null,
      originalLegacyKeys: Array.isArray(value.originalLegacyKeys) ? value.originalLegacyKeys.filter((item): item is string => typeof item === "string") : [],
    };
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return { version: value, migratedAt: null, migratedFrom: null, originalLegacyKeys: [] };
  }
  return null;
}

function asSummary(value: unknown): StoredAuditSummary | null {
  if (!isRecord(value)) return null;
  const overall = clampScore(value.overall);
  if (typeof value.id !== "string" || !value.id || overall === null) return null;
  const auditedAt = isoTimestamp(value.auditedAt) ?? new Date(0).toISOString();
  const url = redactUrl(firstString(value.url));
  return {
    id: value.id,
    url,
    host: firstString(value.host) ?? hostOf(url),
    mode: typeof value.mode === "string" && VALID_MODES.includes(value.mode as AuditMode) ? (value.mode as AuditMode) : "extension",
    overall,
    grade: typeof value.grade === "string" && VALID_GRADES.includes(value.grade as Grade) ? (value.grade as Grade) : gradeForScore(overall),
    confidence: typeof value.confidence === "number" && Number.isFinite(value.confidence) ? Math.min(1, Math.max(0, value.confidence)) : 1,
    auditedAt,
    savedAt: isoTimestamp(value.savedAt) ?? auditedAt,
    durationMs: typeof value.durationMs === "number" && Number.isFinite(value.durationMs) ? Math.max(0, Math.round(value.durationMs)) : 0,
    topFinding: typeof value.topFinding === "string" ? value.topFinding : null,
    hasReport: value.hasReport === true,
    legacy: value.legacy === true,
    ...(typeof value.domMutationBatches === "number" ? { domMutationBatches: Math.max(0, Math.round(value.domMutationBatches)) } : {}),
  };
}

function sortSummaries(rows: StoredAuditSummary[]): StoredAuditSummary[] {
  return [...rows].sort((a, b) => {
    const delta = new Date(b.auditedAt).getTime() - new Date(a.auditedAt).getTime();
    if (delta !== 0 && Number.isFinite(delta)) return delta;
    return b.id.localeCompare(a.id);
  });
}

/**
 * Upgrades the storage schema to v2. Legacy keys are read, normalized and copied
 * into v2 keys, but never deleted, so downgrading the extension cannot lose data.
 * Calling this repeatedly is safe: once the meta version is 2 it only ensures
 * the summary array exists.
 */
export async function migrateLegacyStorage(area: StorageAreaLike, now: number = Date.now()): Promise<MigrationResult> {
  const head = await area.get([META_KEY, AUDITS_KEY]);
  const existingMeta = asMeta(head[META_KEY]);
  const existingSummaries = Array.isArray(head[AUDITS_KEY])
    ? head[AUDITS_KEY].map(asSummary).filter((item): item is StoredAuditSummary => item !== null)
    : [];

  if (existingMeta && existingMeta.version >= STORAGE_VERSION) {
    if (!Array.isArray(head[AUDITS_KEY])) {
      await area.set({ [AUDITS_KEY]: existingSummaries });
    }
    return {
      migrated: false,
      fromVersion: String(existingMeta.version),
      imported: 0,
      importedWithReport: 0,
      legacyKeys: [],
      totalAudits: existingSummaries.length,
    };
  }

  const legacyRaw = await area.get([...LEGACY_AUDIT_ARRAY_KEYS, ...LEGACY_LAST_AUDIT_KEYS, ...LEGACY_ROOT_KEYS]);
  const legacyKeys = Object.keys(legacyRaw).filter((key) => {
    const value = legacyRaw[key];
    return value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0);
  });

  const fallbackTime = new Date(now).toISOString();
  const summaryMap = new Map<string, StoredAuditSummary>();
  for (const row of existingSummaries) summaryMap.set(row.id, row);
  const reportMap = new Map<string, AuditReport>();

  let imported = 0;
  let importedWithReport = 0;
  let order = 0;

  const considerEntry = (entry: unknown, sourceKey: string) => {
    if (!isRecord(entry)) return;
    const full = normalizeLegacyReport(entry);
    if (full) {
      const existing = summaryMap.get(full.id);
      if (existing?.hasReport) return;
      summaryMap.set(full.id, reportToSummary(full, { legacy: true, savedAt: fallbackTime }));
      reportMap.set(full.id, full);
      if (!existing) imported += 1;
      importedWithReport += 1;
      return;
    }
    const summary = summaryFromLegacyEntry(entry, sourceKey, order, fallbackTime);
    order += 1;
    if (!summary) return;
    if (summaryMap.has(summary.id)) return;
    summaryMap.set(summary.id, summary);
    imported += 1;
  };

  for (const key of LEGACY_AUDIT_ARRAY_KEYS) {
    const value = legacyRaw[key];
    if (Array.isArray(value)) {
      for (const entry of value) considerEntry(entry, key);
    }
  }
  let foundLastAudit = false;
  for (const key of LEGACY_LAST_AUDIT_KEYS) {
    const value = legacyRaw[key];
    if (isRecord(value)) {
      foundLastAudit = true;
      considerEntry(value, key);
    }
  }
  if (!foundLastAudit) {
    const rootScore = legacyRaw.score ?? legacyRaw.overallScore;
    const rootUrl = legacyRaw.url ?? legacyRaw.pageUrl;
    if (rootScore !== undefined && rootScore !== null && rootUrl !== undefined && rootUrl !== null) {
      considerEntry(
        { score: rootScore, url: rootUrl, issues: legacyRaw.issues, auditedAt: legacyRaw.auditedAt ?? legacyRaw.timestamp },
        "root",
      );
    }
  }

  const sorted = sortSummaries([...summaryMap.values()]).slice(0, MAX_STORED_AUDITS);
  const keptIds = new Set(sorted.map((row) => row.id));
  const payload: Record<string, unknown> = { [AUDITS_KEY]: sorted };
  for (const [id, report] of reportMap.entries()) {
    if (keptIds.has(id)) payload[reportStorageKey(id)] = report;
  }
  const fromVersion = existingMeta ? String(existingMeta.version) : legacyKeys.length > 0 ? "unversioned" : null;
  const meta: StorageMeta = {
    version: STORAGE_VERSION,
    migratedAt: fallbackTime,
    migratedFrom: fromVersion,
    originalLegacyKeys: legacyKeys,
  };
  payload[META_KEY] = meta;
  await area.set(payload);

  return {
    migrated: true,
    fromVersion,
    imported,
    importedWithReport,
    legacyKeys,
    totalAudits: sorted.length,
  };
}

export async function ensureStorage(area: StorageAreaLike, now: number = Date.now()): Promise<MigrationResult> {
  return migrateLegacyStorage(area, now);
}

export async function loadAuditSummaries(area: StorageAreaLike): Promise<StoredAuditSummary[]> {
  await ensureStorage(area);
  const raw = await area.get(AUDITS_KEY);
  const rows = Array.isArray(raw[AUDITS_KEY]) ? raw[AUDITS_KEY] : [];
  return sortSummaries(rows.map(asSummary).filter((item): item is StoredAuditSummary => item !== null));
}

export async function loadAuditReport(area: StorageAreaLike, id: string): Promise<AuditReport | null> {
  await ensureStorage(area);
  const key = reportStorageKey(id);
  const raw = await area.get(key);
  const value = raw[key];
  return normalizeLegacyReport(value);
}

export async function saveAudit(
  area: StorageAreaLike,
  report: AuditReport,
  options: { domMutationBatches?: number; now?: number; savedAt?: string } = {},
): Promise<StoredAuditSummary> {
  const existing = await loadAuditSummaries(area);
  const savedAt = options.savedAt ?? new Date(options.now ?? Date.now()).toISOString();
  const summary = reportToSummary(report, { domMutationBatches: options.domMutationBatches, savedAt });
  const merged = sortSummaries([summary, ...existing.filter((row) => row.id !== summary.id)]);
  const kept = merged.slice(0, MAX_STORED_AUDITS);
  const dropped = merged.slice(MAX_STORED_AUDITS).filter((row) => row.hasReport);
  await area.set({ [reportStorageKey(summary.id)]: report, [AUDITS_KEY]: kept });
  if (dropped.length > 0) {
    await area.remove(dropped.map((row) => reportStorageKey(row.id)));
  }
  return summary;
}

export async function deleteAudit(area: StorageAreaLike, id: string): Promise<boolean> {
  const existing = await loadAuditSummaries(area);
  if (!existing.some((row) => row.id === id)) return false;
  await area.set({ [AUDITS_KEY]: existing.filter((row) => row.id !== id) });
  await area.remove(reportStorageKey(id));
  return true;
}

export async function clearAudits(area: StorageAreaLike): Promise<number> {
  const existing = await loadAuditSummaries(area);
  const reportKeys = existing.filter((row) => row.hasReport).map((row) => reportStorageKey(row.id));
  await area.set({ [AUDITS_KEY]: [] });
  if (reportKeys.length > 0) await area.remove(reportKeys);
  return existing.length;
}
