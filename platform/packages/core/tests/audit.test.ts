import { describe, expect, it } from "vitest";
import {
  auditHtml,
  ENGINE_VERSION,
  renderJsonReport,
  renderMarkdownReport,
  REPORT_SCHEMA_VERSION,
  runAudit,
  sortChecksForAction,
} from "../src/index";
import {
  GOOD_PROBE,
  GOOD_SHOPIFY_HTML,
  GOOD_URL,
  MINIMAL_HTML,
  PROBLEM_PROBE,
  PROBLEM_SHOPIFY_HTML,
  PROBLEM_URL,
} from "./fixtures";

describe("runAudit", () => {
  it("scores a healthy Shopify storefront with live probe as grade A and full confidence", () => {
    const report = runAudit(
      { url: GOOD_URL, html: GOOD_SHOPIFY_HTML, probe: GOOD_PROBE, mode: "live" },
      { id: "aud_test", now: 1_700_000_000_000 },
    );
    expect(report.schemaVersion).toBe(REPORT_SCHEMA_VERSION);
    expect(report.engineVersion).toBe(ENGINE_VERSION);
    expect(report.id).toBe("aud_test");
    expect(report.mode).toBe("live");
    expect(report.url).toBe(GOOD_URL);
    expect(report.host).toBe("northwind.example");
    expect(report.checks).toHaveLength(40);
    expect(report.score.grade).toBe("A");
    expect(report.score.overall).toBeGreaterThanOrEqual(90);
    expect(report.score.confidence).toBe(1);
    expect(report.summary.failed).toBe(0);
    expect(report.summary.skipped).toBe(0);
    expect(report.summary.criticalFindings).toEqual([]);
    const perf = report.score.categories.find((category) => category.category === "performance");
    expect(perf?.score).toBe(100);
    expect(perf?.status).toBe("pass");
    expect(report.metrics.lcpMs).toBe(2100);
    expect(report.metrics.cls).toBe(0.04);
    expect(report.metrics.thirdPartyScriptCount).toBe(1);
    expect(report.metrics.imageCount).toBe(2);
    expect(report.metrics.appCount).toBe(1);
    expect(report.metrics.trackerCount).toBe(1);
    expect(report.detection.detected).toBe(true);
  });

  it("flags a weak storefront across performance, SEO and trust", () => {
    const report = auditHtml(PROBLEM_SHOPIFY_HTML, { url: PROBLEM_URL, probe: PROBLEM_PROBE, now: 1_700_000_000_000 });
    expect(report.score.grade).toBe("F");
    expect(report.score.overall).toBeLessThan(50);
    expect(report.mode).toBe("live");
    const byId = new Map(report.checks.map((check) => [check.id, check]));
    expect(byId.get("perf.lcp")?.status).toBe("fail");
    expect(byId.get("perf.cls")?.status).toBe("fail");
    expect(byId.get("perf.tbt")?.status).toBe("fail");
    expect(byId.get("perf.page-weight")?.status).toBe("fail");
    expect(byId.get("perf.requests")?.status).toBe("fail");
    expect(byId.get("perf.render-blocking")?.status).toBe("fail");
    expect(byId.get("seo.title")?.status).toBe("fail");
    expect(byId.get("seo.meta-description")?.status).toBe("fail");
    expect(byId.get("seo.h1")?.status).toBe("warn");
    expect(byId.get("seo.indexability")?.status).toBe("fail");
    expect(byId.get("seo.lang")?.status).toBe("fail");
    expect(byId.get("seo.image-alt")?.status).toBe("fail");
    expect(byId.get("trust.https")?.status).toBe("pass");
    expect(byId.get("trust.mixed-content")?.status).toBe("warn");
    expect(byId.get("trust.consent-signal")?.status).toBe("fail");
    expect(byId.get("trust.tracker-budget")?.status).toBe("warn");
    expect(byId.get("trust.policy-links")?.status).toBe("fail");
    expect(byId.get("shopify.platform")?.status).toBe("pass");
    expect(byId.get("shopify.theme")?.status).toBe("warn");
    expect(report.summary.criticalFindings.length).toBeGreaterThan(0);
    expect(report.summary.criticalFindings.length).toBeLessThanOrEqual(5);
  });

  it("skips runtime performance checks in snapshot mode without penalizing the overall score", () => {
    const live = auditHtml(GOOD_SHOPIFY_HTML, { url: GOOD_URL, probe: GOOD_PROBE });
    const snapshot = auditHtml(GOOD_SHOPIFY_HTML, { url: GOOD_URL });
    expect(snapshot.mode).toBe("snapshot");
    const skippedIds = snapshot.checks.filter((check) => check.status === "skip").map((check) => check.id);
    expect(skippedIds).toEqual(expect.arrayContaining(["perf.lcp", "perf.cls", "perf.tbt", "perf.page-weight", "perf.requests"]));
    for (const id of skippedIds) {
      const check = snapshot.checks.find((item) => item.id === id)!;
      expect(check.score).toBeNull();
      expect(check.recommendation).toBeNull();
    }
    expect(snapshot.score.overall).toBe(live.score.overall);
    expect(snapshot.score.grade).toBe(live.score.grade);
    expect(snapshot.score.confidence).toBeLessThan(1);
    expect(snapshot.score.confidence).toBeGreaterThan(0.5);
    expect(snapshot.summary.skipped).toBe(skippedIds.length);
  });

  it("detects non-Shopify pages and skips Shopify-only checks", () => {
    const report = auditHtml(MINIMAL_HTML, { url: "https://plain.example/page" });
    expect(report.detection.detected).toBe(false);
    const byId = new Map(report.checks.map((check) => [check.id, check]));
    expect(byId.get("shopify.platform")?.status).toBe("fail");
    for (const id of ["shopify.theme", "shopify.app-budget", "shopify.cdn-preconnect", "shopify.store-schema"]) {
      expect(byId.get(id)?.status).toBe("skip");
      expect(byId.get(id)?.score).toBeNull();
    }
    expect(byId.get("seo.title")?.status).toBe("pass");
    expect(byId.get("seo.internal-links")?.status).toBe("pass");
    expect(byId.get("seo.image-alt")?.status).toBe("skip");
    expect(byId.get("trust.https")?.status).toBe("pass");
    expect(report.score.categories.find((category) => category.category === "shopify")?.status).toBe("fail");
  });

  it("generates deterministic ids and respects explicit ids", () => {
    const a = auditHtml(GOOD_SHOPIFY_HTML, { url: GOOD_URL, now: 123 });
    const b = auditHtml(GOOD_SHOPIFY_HTML, { url: GOOD_URL, now: 123 });
    const c = auditHtml(GOOD_SHOPIFY_HTML, { url: GOOD_URL, now: 124 });
    expect(a.id).toBe(b.id);
    expect(a.id).not.toBe(c.id);
    expect(a.id).toMatch(/^aud_[a-z0-9]+$/);
    expect(auditHtml(GOOD_SHOPIFY_HTML, { id: "custom-id" }).id).toBe("custom-id");
  });

  it("strips query parameters before storing the audited URL", () => {
    const report = auditHtml(GOOD_SHOPIFY_HTML, {
      url: "https://northwind.example/collections/all?email=shopper@example.com&token=abc#reviews",
    });
    expect(report.url).toBe("https://northwind.example/collections/all");
    expect(JSON.stringify(report)).not.toContain("shopper@example.com");
    expect(JSON.stringify(report)).not.toContain("token=abc");
  });

  it("renders Markdown and JSON reports with prioritized findings", () => {
    const report = auditHtml(PROBLEM_SHOPIFY_HTML, { url: PROBLEM_URL, probe: PROBLEM_PROBE });
    const markdown = renderMarkdownReport(report);
    expect(markdown).toContain("# ShopGrade audit: weak-store.example");
    expect(markdown).toContain("## Category scores");
    expect(markdown).toContain("## Critical findings");
    expect(markdown).toContain("## Prioritized issues");
    expect(markdown).toContain("### ");
    expect(markdown).toContain("**Fix:**");
    const parsed = JSON.parse(renderJsonReport(report)) as typeof report;
    expect(parsed.id).toBe(report.id);
    expect(parsed.checks).toHaveLength(40);
    const sorted = sortChecksForAction(report.checks);
    expect(sorted[0]?.status).toBe("fail");
    expect(sorted.at(-1)?.status).toBe("pass");
  });

  it("renders an empty-ish report cleanly when nothing is actionable", () => {
    const report = auditHtml(GOOD_SHOPIFY_HTML, { url: GOOD_URL, probe: GOOD_PROBE });
    const markdown = renderMarkdownReport(report);
    expect(markdown).toContain("No failed or warning checks in this audit.");
    expect(markdown).toContain("## Passed checks");
  });
});
