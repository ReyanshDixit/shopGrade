import { auditHtml, type AuditReport } from "@shopgrade/core";
import { describe, expect, it } from "vitest";
import {
  AUDITS_KEY,
  MAX_STORED_AUDITS,
  META_KEY,
  STORAGE_VERSION,
  clearAudits,
  deleteAudit,
  gradeForScore,
  isAuditableUrl,
  loadAuditReport,
  loadAuditSummaries,
  migrateLegacyStorage,
  reportStorageKey,
  saveAudit,
  type StorageAreaLike,
  type StorageMeta,
} from "../src/storage";

class MockStorageArea implements StorageAreaLike {
  readonly data = new Map<string, unknown>();
  setCalls = 0;

  constructor(initial: Record<string, unknown> = {}) {
    for (const [key, value] of Object.entries(initial)) this.data.set(key, structuredClone(value));
  }

  async get(keys: string | string[] | null): Promise<Record<string, unknown>> {
    if (keys === null) {
      return Object.fromEntries([...this.data.entries()].map(([key, value]) => [key, structuredClone(value)]));
    }
    const list = Array.isArray(keys) ? keys : [keys];
    const result: Record<string, unknown> = {};
    for (const key of list) {
      if (this.data.has(key)) result[key] = structuredClone(this.data.get(key));
    }
    return result;
  }

  async set(items: Record<string, unknown>): Promise<void> {
    this.setCalls += 1;
    for (const [key, value] of Object.entries(items)) this.data.set(key, structuredClone(value));
  }

  async remove(keys: string | string[]): Promise<void> {
    for (const key of Array.isArray(keys) ? keys : [keys]) this.data.delete(key);
  }
}

const NOW = Date.UTC(2026, 11, 15, 10, 0, 0);

const SIMPLE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ShopGrade test storefront for extension</title>
  <meta name="description" content="A compact test storefront page used to verify extension storage behavior across all report fields.">
</head>
<body><h1>Test storefront</h1><img src="https://cdn.shopify.com/a.webp" alt="Test" width="400" height="300"></body>
</html>`;

function makeReport(id: string, now: number, overrides: Partial<AuditReport> = {}): AuditReport {
  return {
    ...auditHtml(SIMPLE_HTML, {
      id,
      now,
      url: "https://shop.example/products/tote?email=hidden@example.com#reviews",
      mode: "extension",
      probe: { lcpMs: 2400, cls: 0.05, tbtMs: 120, navigation: { ttfbMs: 350 }, resources: { count: 12, transferSizeBytes: 200_000 } },
    }),
    ...overrides,
  };
}

describe("gradeForScore and isAuditableUrl", () => {
  it("maps scores to the platform grade bands", () => {
    expect(gradeForScore(100)).toBe("A");
    expect(gradeForScore(90)).toBe("A");
    expect(gradeForScore(89.9)).toBe("B");
    expect(gradeForScore(80)).toBe("B");
    expect(gradeForScore(65)).toBe("C");
    expect(gradeForScore(50)).toBe("D");
    expect(gradeForScore(49.9)).toBe("F");
    expect(gradeForScore(0)).toBe("F");
  });

  it("accepts only http(s) URLs for auditing", () => {
    expect(isAuditableUrl("https://store.example")).toBe(true);
    expect(isAuditableUrl("http://localhost:3000")).toBe(true);
    expect(isAuditableUrl("chrome://extensions")).toBe(false);
    expect(isAuditableUrl("about:blank")).toBe(false);
    expect(isAuditableUrl("file:///tmp/page.html")).toBe(false);
    expect(isAuditableUrl(null)).toBe(false);
    expect(isAuditableUrl("")).toBe(false);
  });
});

describe("legacy storage migration", () => {
  it("initializes a fresh v2 store without legacy keys", async () => {
    const area = new MockStorageArea();
    const result = await migrateLegacyStorage(area, NOW);
    expect(result).toMatchObject({ migrated: true, fromVersion: null, imported: 0, legacyKeys: [], totalAudits: 0 });
    const meta = area.data.get(META_KEY) as StorageMeta;
    expect(meta.version).toBe(STORAGE_VERSION);
    expect(meta.migratedAt).toBe(new Date(NOW).toISOString());
    expect(meta.migratedFrom).toBeNull();
    expect(area.data.get(AUDITS_KEY)).toEqual([]);
    expect(await loadAuditSummaries(area)).toEqual([]);
  });

  it("imports legacy audit arrays and lastAudit summaries, normalizes fields and redacts URLs", async () => {
    const legacyAudits = [
      {
        id: "legacy_a1",
        url: "https://shop.example/products/tote?email=private@example.com#top",
        score: 84,
        createdAt: "2026-01-02T10:00:00.000Z",
        issues: [{ message: "Missing meta description" }],
      },
      { pageUrl: "http://old.example/", overallScore: 42, timestamp: 1_735_900_000_000, issues: ["Slow LCP"] },
      { url: "https://skip.example/", notes: "no score, should be ignored" },
    ];
    const lastAudit = {
      url: "https://last.example/collections/all?utm_source=email",
      overallScore: "67",
      createdAt: "2026-02-01T00:00:00.000Z",
      issues: "No consent banner detected",
    };
    const area = new MockStorageArea({
      audits: legacyAudits,
      lastAudit,
      score: 99,
      overallScore: 99,
      url: "https://root-should-be-ignored.example/",
      issues: ["Root issue should not win when lastAudit exists"],
      unrelated: { keep: true },
    });

    const result = await migrateLegacyStorage(area, NOW);
    expect(result.migrated).toBe(true);
    expect(result.fromVersion).toBe("unversioned");
    expect(result.imported).toBe(3);
    expect(result.importedWithReport).toBe(0);
    expect(result.legacyKeys).toEqual(expect.arrayContaining(["audits", "lastAudit", "score", "url", "issues"]));
    expect(result.totalAudits).toBe(3);

    const summaries = (await area.get(AUDITS_KEY))[AUDITS_KEY] as Array<Record<string, unknown>>;
    expect(summaries).toHaveLength(3);
    expect(summaries[0]).toMatchObject({
      url: "https://last.example/collections/all",
      overall: 67,
      grade: "C",
      topFinding: "No consent banner detected",
      auditedAt: "2026-02-01T00:00:00.000Z",
    });
    const byId = new Map(summaries.map((row) => [row.id, row]));
    expect(byId.get("legacy_a1")).toMatchObject({
      url: "https://shop.example/products/tote",
      host: "shop.example",
      overall: 84,
      grade: "B",
      topFinding: "Missing meta description",
      hasReport: false,
      legacy: true,
      mode: "extension",
    });
    const timestampRow = summaries.find((row) => row.url === "http://old.example/");
    expect(timestampRow).toMatchObject({
      host: "old.example",
      overall: 42,
      grade: "F",
      topFinding: "Slow LCP",
      auditedAt: new Date(1_735_900_000_000).toISOString(),
    });
    expect(String(timestampRow?.id)).toMatch(/^leg_/);
    expect(JSON.stringify(summaries)).not.toContain("private@example.com");
    expect(JSON.stringify(summaries)).not.toContain("utm_source");
    expect(JSON.stringify(summaries)).not.toContain("Root issue should not win");

    const meta = area.data.get(META_KEY) as StorageMeta;
    expect(meta.version).toBe(2);
    expect(meta.migratedFrom).toBe("unversioned");
    expect(meta.originalLegacyKeys).toEqual(expect.arrayContaining(["audits", "lastAudit"]));

    // Legacy keys are preserved verbatim so downgrading cannot lose data.
    expect(area.data.get("audits")).toEqual(legacyAudits);
    expect(area.data.get("lastAudit")).toEqual(lastAudit);
    expect(await loadAuditReport(area, "legacy_a1")).toBeNull();
  });

  it("falls back to root score/url/issues keys when no lastAudit object exists", async () => {
    const area = new MockStorageArea({
      score: 55,
      pageUrl: "https://single.example/?ref=abc",
      issues: ["Unoptimised hero image", "Missing alt text"],
    });
    const result = await migrateLegacyStorage(area, NOW);
    expect(result.imported).toBe(1);
    const summaries = await loadAuditSummaries(area);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      url: "https://single.example/",
      host: "single.example",
      overall: 55,
      grade: "D",
      topFinding: "Unoptimised hero image",
      hasReport: false,
      legacy: true,
    });
  });

  it("migrates multiple legacy array keys and deduplicates by id and score-less entries", async () => {
    const shared = { id: "dup_1", url: "https://dup.example/", overallScore: 73, createdAt: "2026-03-01T00:00:00.000Z" };
    const area = new MockStorageArea({
      audits: [shared],
      shopgrade_audits: [shared, { id: "second", url: "https://second.example/", score: 91, auditedAt: "2026-03-02T00:00:00.000Z" }],
      sg_history: [{ id: "no-url", score: 50 }, { id: "no-score", url: "https://x.example/" }],
    });
    const result = await migrateLegacyStorage(area, NOW);
    expect(result.imported).toBe(2);
    const summaries = await loadAuditSummaries(area);
    expect(summaries.map((row) => row.id)).toEqual(["second", "dup_1"]);
    expect(summaries[0]?.grade).toBe("A");
  });

  it("imports a full legacy report when check-level data exists and redacts its URL", async () => {
    const original = makeReport("aud_full_legacy", NOW);
    const legacyReport = {
      ...original,
      schemaVersion: undefined,
      engineVersion: undefined,
      url: "https://shop.example/products/tote?session=secret#details",
      score: { ...original.score, grade: "A" },
    };
    delete (legacyReport as Record<string, unknown>).schemaVersion;
    delete (legacyReport as Record<string, unknown>).engineVersion;
    const area = new MockStorageArea({ lastAudit: legacyReport });
    const result = await migrateLegacyStorage(area, NOW);
    expect(result.imported).toBe(1);
    expect(result.importedWithReport).toBe(1);
    const summaries = await loadAuditSummaries(area);
    expect(summaries[0]).toMatchObject({ id: "aud_full_legacy", hasReport: true, legacy: true, url: "https://shop.example/products/tote" });
    const stored = await loadAuditReport(area, "aud_full_legacy");
    expect(stored).not.toBeNull();
    expect(stored?.schemaVersion).toBe(1);
    expect(stored?.engineVersion).toBe("legacy");
    expect(stored?.checks.length).toBe(28);
    expect(stored?.url).toBe("https://shop.example/products/tote");
    expect(area.data.has(reportStorageKey("aud_full_legacy"))).toBe(true);
    expect(JSON.stringify(area.data.get(reportStorageKey("aud_full_legacy")))).not.toContain("secret");
  });

  it("treats corrupted report-like objects as summaries instead of trusting broken checks", async () => {
    const area = new MockStorageArea({
      lastAudit: {
        id: "corrupt_1",
        url: "https://broken.example/",
        score: { overall: 61, grade: "D", categories: [] },
        checks: [{ id: "x", title: "Broken", status: "weird", category: "seo" }],
        createdAt: "2026-04-01T00:00:00.000Z",
      },
    });
    const result = await migrateLegacyStorage(area, NOW);
    expect(result.imported).toBe(1);
    expect(result.importedWithReport).toBe(0);
    const summaries = await loadAuditSummaries(area);
    expect(summaries[0]).toMatchObject({ id: "corrupt_1", url: "https://broken.example/", overall: 61, hasReport: false, legacy: true });
  });

  it("is idempotent, upgrades a v1 meta record once, and skips already-v2 stores", async () => {
    const area = new MockStorageArea({
      [META_KEY]: { version: 1 },
      audits: [{ id: "once", url: "https://once.example/", score: 88, createdAt: "2026-01-01T00:00:00.000Z" }],
    });
    const first = await migrateLegacyStorage(area, NOW);
    expect(first.migrated).toBe(true);
    expect(first.fromVersion).toBe("1");
    expect(first.imported).toBe(1);
    const setsAfterFirst = area.setCalls;
    const second = await migrateLegacyStorage(area, NOW + 1000);
    expect(second).toMatchObject({ migrated: false, fromVersion: "2", imported: 0, totalAudits: 1 });
    expect(area.setCalls).toBe(setsAfterFirst);

    const already = new MockStorageArea({ [META_KEY]: { version: 2, migratedAt: "2026-01-01T00:00:00.000Z", migratedFrom: null, originalLegacyKeys: [] }, audits: [{ id: "ignored_after_v2", url: "https://x.example/", score: 10 }] });
    const third = await migrateLegacyStorage(already, NOW);
    expect(third.migrated).toBe(false);
    expect(await loadAuditSummaries(already)).toEqual([]);
  });

  it("handles v2 summaries already present without meta and merges legacy entries", async () => {
    const existing = {
      id: "existing_1",
      url: "https://existing.example/",
      host: "existing.example",
      mode: "extension",
      overall: 90,
      grade: "A",
      confidence: 0.9,
      auditedAt: "2026-05-01T00:00:00.000Z",
      savedAt: "2026-05-01T00:00:00.000Z",
      durationMs: 120,
      topFinding: null,
      hasReport: false,
      legacy: false,
    };
    const area = new MockStorageArea({
      [AUDITS_KEY]: [existing],
      audits: [{ id: "old_1", url: "https://old.example/", score: 45, createdAt: "2026-01-01T00:00:00.000Z" }],
    });
    const result = await migrateLegacyStorage(area, NOW);
    expect(result.imported).toBe(1);
    const summaries = await loadAuditSummaries(area);
    expect(summaries.map((row) => row.id)).toEqual(["existing_1", "old_1"]);
  });

  it("creates the summary array when a v2 store is missing it", async () => {
    const area = new MockStorageArea({ [META_KEY]: { version: 2, migratedAt: null, migratedFrom: null, originalLegacyKeys: [] } });
    const result = await migrateLegacyStorage(area, NOW);
    expect(result.migrated).toBe(false);
    expect(area.data.get(AUDITS_KEY)).toEqual([]);
  });
});

describe("v2 audit storage", () => {
  it("saves, lists and loads full reports with redacted URLs", async () => {
    const area = new MockStorageArea();
    const report = makeReport("aud_save_001", NOW);
    const summary = await saveAudit(area, report, { domMutationBatches: 7, savedAt: "2026-12-15T10:05:00.000Z" });
    expect(summary).toMatchObject({
      id: "aud_save_001",
      url: "https://shop.example/products/tote",
      host: "shop.example",
      mode: "extension",
      grade: expect.any(String),
      hasReport: true,
      legacy: false,
      domMutationBatches: 7,
      savedAt: "2026-12-15T10:05:00.000Z",
    });
    const loaded = await loadAuditReport(area, "aud_save_001");
    expect(loaded).toEqual(report);
    expect(JSON.stringify(loaded)).not.toContain("hidden@example.com");
    expect(loaded?.score.grade).toBe(summary.grade);
    expect(summary.topFinding).toEqual(expect.any(String));
  });

  it("updates an existing report in place instead of creating duplicates", async () => {
    const area = new MockStorageArea();
    await saveAudit(area, makeReport("aud_same", NOW), { savedAt: new Date(NOW).toISOString() });
    const updatedReport = makeReport("aud_same", NOW + 60_000, { score: { ...makeReport("aud_same", NOW).score, overall: 71, grade: "C" } });
    await saveAudit(area, updatedReport, { savedAt: new Date(NOW + 60_000).toISOString() });
    const summaries = await loadAuditSummaries(area);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ id: "aud_same", overall: 71, grade: "C" });
    expect((await loadAuditReport(area, "aud_same"))?.score.overall).toBe(71);
  });

  it("sorts history newest first", async () => {
    const area = new MockStorageArea();
    await saveAudit(area, makeReport("aud_old", NOW - 86_400_000), { savedAt: new Date(NOW - 86_400_000).toISOString() });
    await saveAudit(area, makeReport("aud_new", NOW), { savedAt: new Date(NOW).toISOString() });
    await saveAudit(area, makeReport("aud_mid", NOW - 43_200_000), { savedAt: new Date(NOW - 43_200_000).toISOString() });
    expect((await loadAuditSummaries(area)).map((row) => row.id)).toEqual(["aud_new", "aud_mid", "aud_old"]);
  });

  it("deletes one report or clears all reports and their payloads", async () => {
    const area = new MockStorageArea();
    await saveAudit(area, makeReport("aud_a", NOW - 2000));
    await saveAudit(area, makeReport("aud_b", NOW - 1000));
    expect(await deleteAudit(area, "aud_a")).toBe(true);
    expect(await deleteAudit(area, "aud_a")).toBe(false);
    expect(area.data.has(reportStorageKey("aud_a"))).toBe(false);
    expect(await loadAuditReport(area, "aud_a")).toBeNull();
    expect((await loadAuditSummaries(area)).map((row) => row.id)).toEqual(["aud_b"]);

    const legacyArea = new MockStorageArea({ audits: [{ id: "legacy_x", url: "https://legacy.example/", score: 70, createdAt: "2026-01-01T00:00:00.000Z" }] });
    await saveAudit(legacyArea, makeReport("aud_c", NOW));
    expect(await clearAudits(legacyArea)).toBe(2);
    expect(await loadAuditSummaries(legacyArea)).toEqual([]);
    expect(legacyArea.data.has(reportStorageKey("aud_c"))).toBe(false);
    expect(await clearAudits(legacyArea)).toBe(0);
  });

  it("caps stored history at 50 and removes dropped report payloads", async () => {
    const area = new MockStorageArea();
    for (let index = 0; index < MAX_STORED_AUDITS + 2; index += 1) {
      const stamp = NOW + index * 60_000;
      await saveAudit(area, makeReport(`aud_${String(index).padStart(3, "0")}`, stamp), { savedAt: new Date(stamp).toISOString() });
    }
    const summaries = await loadAuditSummaries(area);
    expect(summaries).toHaveLength(MAX_STORED_AUDITS);
    expect(summaries[0]?.id).toBe("aud_051");
    expect(summaries[MAX_STORED_AUDITS - 1]?.id).toBe("aud_002");
    expect(await loadAuditReport(area, "aud_000")).toBeNull();
    expect(await loadAuditReport(area, "aud_001")).toBeNull();
    expect(area.data.has(reportStorageKey("aud_000"))).toBe(false);
    expect(await loadAuditReport(area, "aud_051")).not.toBeNull();
  });

  it("keeps legacy summary-only entries alongside new audits", async () => {
    const area = new MockStorageArea({ audits: [{ id: "legacy_one", url: "https://legacy.example/", score: 72, createdAt: "2026-01-01T00:00:00.000Z" }] });
    await saveAudit(area, makeReport("aud_new_one", NOW));
    const summaries = await loadAuditSummaries(area);
    expect(summaries.map((row) => row.id)).toEqual(["aud_new_one", "legacy_one"]);
    expect(summaries[1]).toMatchObject({ hasReport: false, legacy: true });
    expect(await loadAuditReport(area, "legacy_one")).toBeNull();
  });
});
