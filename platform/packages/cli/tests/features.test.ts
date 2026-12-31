import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditHtml, gradeFromScore, type AuditReport } from "@shopgrade/core";
import { CliUsageError, parseArgs } from "../src/args";
import { renderJunit, renderSarif } from "../src/formats";
import { runCli, type CliIo } from "../src/runner";
import { HEALTHY_HTML, WEAK_HTML } from "./fixtures";

function capture(overrides: Partial<CliIo> = {}): { io: CliIo; out: () => string; err: () => string } {
  let stdout = "";
  let stderr = "";
  const io: CliIo = {
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
    env: { NO_COLOR: "1" },
    colorDefault: false,
    ...overrides,
  };
  return { io, out: () => stdout, err: () => stderr };
}

function page(title: string, body: string, extraHead = ""): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>${extraHead}</head><body><main><h1>${title}</h1>${body}</main></body></html>`;
}

interface MockRoute {
  status?: number;
  statusText?: string;
  body: string;
  contentType?: string;
}

function mockSite(routes: Record<string, MockRoute>): { fetchImpl: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    const route = routes[url];
    if (!route) return new Response("Not found", { status: 404, statusText: "Not Found" });
    return new Response(route.body, {
      status: route.status ?? 200,
      statusText: route.statusText ?? (route.status === 500 ? "Internal Server Error" : "OK"),
      headers: { "content-type": route.contentType ?? "text/html; charset=utf-8" },
    });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const START_URL = "https://crawl.example/";

const SITEMAP_XML = `<?xml version="1.0" encoding="UTF-8"?>
<urlset>
  <url><loc>https://crawl.example/products/b/</loc></url>
  <url><loc>https://crawl.example/products/a</loc></url>
  <url><loc>https://other.example/outside</loc></url>
  <url><loc>https://crawl.example/files/guide.pdf</loc></url>
  <url><loc>https://crawl.example/</loc></url>
</urlset>`;

function mainRoutes(): Record<string, MockRoute> {
  return {
    [START_URL]: {
      body: page(
        "Crawl test home page",
        `<a href="/products/a">Product A</a>
         <a href="/collections/all">Shop all</a>
         <a href="/cart">Cart</a>
         <a href="/cdn/theme.js">Theme script</a>
         <a href="https://other.example/out">External</a>
         <a href="mailto:hi@crawl.example">Email</a>`,
      ),
    },
    "https://crawl.example/sitemap.xml": { body: SITEMAP_XML, contentType: "application/xml" },
    "https://crawl.example/products/b": {
      body: page("Product B", `<a href="/pages/contact">Contact</a>`),
    },
    "https://crawl.example/products/a": { body: page("Product A", "<p>Product details</p>") },
    "https://crawl.example/collections/all": { body: page("All products", "<p>Collection</p>") },
    "https://crawl.example/pages/contact": {
      body: page("Contact", `<a href="/pages/too-deep">Too deep</a>`),
    },
    "https://crawl.example/pages/too-deep": { body: page("Too deep", "<p>Never crawled</p>") },
  };
}

let dir = "";
let healthyFile = "";
let weakFile = "";

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "shopgrade-cli-features-"));
  healthyFile = path.join(dir, "healthy.html");
  weakFile = path.join(dir, "weak.html");
  await writeFile(healthyFile, HEALTHY_HTML, "utf8");
  await writeFile(weakFile, WEAK_HTML, "utf8");
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("CLI argument parsing for crawl, compare and formats", () => {
  it("parses format shorthands and crawl/compare options", () => {
    expect(parseArgs(["audit", "store.html", "--format", "sarif"], {}, false)).toMatchObject({ command: "audit", format: "sarif" });
    expect(parseArgs(["audit", "store.html", "--sarif"], {}, false)).toMatchObject({ format: "sarif" });
    expect(parseArgs(["audit", "store.html", "--junit"], {}, false)).toMatchObject({ format: "junit" });
    expect(parseArgs(["audit", "store.html", "--format", "md"], {}, false)).toMatchObject({ format: "markdown" });
    expect(parseArgs(["audit", "store.html", "--format", "junit"], {}, false)).toMatchObject({ format: "junit" });

    expect(
      parseArgs(
        [
          "crawl",
          "https://store.example/",
          "--max-pages",
          "25",
          "--depth",
          "3",
          "--format",
          "sarif",
          "-o",
          "crawl.sarif",
          "--min-score",
          "80",
          "--max-skip-ratio",
          "0.2",
          "--fail-on",
          "high",
          "--timeout",
          "10",
          "--proxy",
          "https://api.shopgrade.dev/",
          "--no-color",
        ],
        {},
        true,
      ),
    ).toMatchObject({
      command: "crawl",
      target: "https://store.example/",
      format: "sarif",
      outputPath: "crawl.sarif",
      maxPages: 25,
      maxDepth: 3,
      minScore: 80,
      maxConfidenceDrop: 0.2,
      failOn: "high",
      timeoutMs: 10_000,
      proxyUrl: "https://api.shopgrade.dev",
      color: false,
    });
    expect(parseArgs(["crawl", "https://store.example"], {}, false)).toMatchObject({ maxPages: 10, maxDepth: 2, format: "human" });

    expect(
      parseArgs(
        ["compare", "before.json", "after.json", "--format", "json", "--fail-on-regression", "--min-score", "75", "--no-color", "-o", "diff.json"],
        {},
        true,
      ),
    ).toMatchObject({
      command: "compare",
      before: "before.json",
      after: "after.json",
      format: "json",
      failOnRegression: true,
      minScore: 75,
      outputPath: "diff.json",
      color: false,
    });
    expect(parseArgs(["compare", "a.json", "b.json", "--markdown"], {}, false)).toMatchObject({ format: "markdown", failOnRegression: false, minScore: null });
    expect(parseArgs(["compare", "a.json", "b.json", "--md"], {}, false)).toMatchObject({ format: "markdown" });
    expect(parseArgs(["compare", "a.json", "b.json", "--json"], {}, false)).toMatchObject({ format: "json" });
  });

  it("rejects invalid crawl/compare arguments and formats", () => {
    expect(() => parseArgs(["crawl"], {}, false)).toThrow(CliUsageError);
    expect(() => parseArgs(["crawl"], {}, false)).toThrow(/Missing crawl start URL/);
    expect(() => parseArgs(["crawl", "snapshot.html"], {}, false)).toThrow(/http:\/\/ or https:\/\//);
    expect(() => parseArgs(["crawl", "https://x.example", "--max-pages", "0"], {}, false)).toThrow(/between 1 and 200/);
    expect(() => parseArgs(["crawl", "https://x.example", "--max-pages", "1.5"], {}, false)).toThrow(/integer between 1 and 200/);
    expect(() => parseArgs(["crawl", "https://x.example", "--max-pages"], {}, false)).toThrow(/requires a value/);
    expect(() => parseArgs(["crawl", "https://x.example", "--depth", "11"], {}, false)).toThrow(/between 0 and 10/);
    expect(() => parseArgs(["crawl", "https://x.example", "--depth", "-1"], {}, false)).toThrow(/between 0 and 10/);
    expect(() => parseArgs(["crawl", "https://x.example", "--bogus"], {}, false)).toThrow(/Unknown option/);
    expect(() => parseArgs(["audit", "x.html", "--format", "xml"], {}, false)).toThrow(/human, json, markdown, sarif, junit/);
    expect(() => parseArgs(["crawl", "https://x.example", "--format", "xml"], {}, false)).toThrow(/human, json, markdown, sarif, junit/);
    expect(() => parseArgs(["audit", "x.html", "--format"], {}, false)).toThrow(/requires a value/);
    expect(() => parseArgs(["compare", "only.json"], {}, false)).toThrow(/requires two saved audit reports/);
    expect(() => parseArgs(["compare", "a.json", "b.json", "c.json"], {}, false)).toThrow(/extra argument/);
    expect(() => parseArgs(["compare", "a.json", "b.json", "--format", "sarif"], {}, false)).toThrow(/human, json, markdown/);
    expect(() => parseArgs(["compare", "a.json", "b.json", "--min-score", "-5"], {}, false)).toThrow(/between 0 and 100/);
    expect(() => parseArgs(["compare", "a.json", "b.json", "--min-score"], {}, false)).toThrow(/requires a value/);
    expect(() => parseArgs(["compare", "a.json", "b.json", "--bogus"], {}, false)).toThrow(/Unknown option/);
  });

  it("documents the new commands and formats in help output", async () => {
    const help = capture();
    expect(await runCli(["--help"], help.io)).toBe(0);
    expect(help.out()).toContain("shopgrade crawl <url>");
    expect(help.out()).toContain("shopgrade compare <before.json> <after.json>");
    expect(help.out()).toContain("--format <format>");
    expect(help.out()).toContain("sarif");
    expect(help.out()).toContain("junit");
    expect(help.out()).toContain("--max-pages");
    expect(help.out()).toContain("--fail-on-regression");
  });
});

describe("CLI SARIF and JUnit output", () => {
  it("renders SARIF 2.1.0 for audit reports with error/warning results", async () => {
    const { io, out, err } = capture();
    expect(await runCli(["audit", weakFile, "--format", "sarif"], io)).toBe(0);
    expect(err()).toBe("");
    const log = JSON.parse(out()) as {
      $schema: string;
      version: string;
      runs: Array<{
        tool: { driver: { name: string; version: string; rules: Array<{ id: string }> } };
        results: Array<{
          ruleId: string;
          ruleIndex: number;
          level: string;
          message: { text: string };
          locations: Array<{ physicalLocation: { artifactLocation: { uri: string } } }>;
          properties: { category: string; status: string; impact: string };
        }>;
      }>;
    };
    expect(log.$schema).toBe("https://json.schemastore.org/sarif-2.1.0.json");
    expect(log.version).toBe("2.1.0");
    const run = log.runs[0]!;
    expect(run.tool.driver.name).toBe("ShopGrade");
    expect(run.tool.driver.version).toBe("1.1.0");
    expect(run.tool.driver.rules).toHaveLength(40);
    const ruleIds = new Set(run.tool.driver.rules.map((rule) => rule.id));
    const report = auditHtml(WEAK_HTML);
    const failed = report.checks.filter((check) => check.status === "fail").length;
    const warned = report.checks.filter((check) => check.status === "warn").length;
    expect(run.results).toHaveLength(failed + warned);
    expect(run.results.filter((result) => result.level === "error")).toHaveLength(failed);
    expect(run.results.filter((result) => result.level === "warning")).toHaveLength(warned);
    for (const result of run.results) {
      expect(ruleIds.has(result.ruleId)).toBe(true);
      expect(result.ruleIndex).toBeGreaterThanOrEqual(0);
      expect(result.message.text).toContain("Fix:");
      expect(["error", "warning"]).toContain(result.level);
      expect(result.locations[0]?.physicalLocation.artifactLocation.uri).toBe("snapshot.html");
      expect(out()).not.toContain("<!doctype");
    }
    expect(out()).not.toContain("<body");

    const healthy = capture();
    expect(await runCli(["audit", healthyFile, "--sarif"], healthy.io)).toBe(0);
    const healthyLog = JSON.parse(healthy.out()) as { runs: Array<{ results: unknown[]; tool: { driver: { rules: unknown[] } } }> };
    expect(healthyLog.runs[0]?.results).toEqual([]);
    expect(healthyLog.runs[0]?.tool.driver.rules).toHaveLength(40);
  });

  it("uses the audited URL as the SARIF location when available", () => {
    const report = auditHtml(WEAK_HTML, { url: "https://store.example/collections/all?utm_source=x" });
    const log = JSON.parse(renderSarif([{ report }])) as {
      runs: Array<{ results: Array<{ locations: Array<{ physicalLocation: { artifactLocation: { uri: string } } }> }> }>;
    };
    expect(log.runs[0]!.results.length).toBeGreaterThan(0);
    for (const result of log.runs[0]!.results) {
      expect(result.locations[0]?.physicalLocation.artifactLocation.uri).toBe("https://store.example/collections/all");
    }
  });

  it("renders JUnit XML with testcases, failures, warnings and skipped checks", async () => {
    const { io, out, err } = capture();
    expect(await runCli(["audit", weakFile, "--junit"], io)).toBe(0);
    expect(err()).toBe("");
    const xml = out();
    const report = auditHtml(WEAK_HTML);
    const failed = report.checks.filter((check) => check.status === "fail").length;
    const skipped = report.checks.filter((check) => check.status === "skip").length;
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toMatch(
      new RegExp(`<testsuites name="ShopGrade" tests="40" failures="${failed}" errors="0" skipped="${skipped}">`),
    );
    expect(xml).toContain(`<testsuite name="HTML snapshot" tests="40" failures="${failed}" errors="0" skipped="${skipped}"`);
    expect(xml.match(/<testcase /g)).toHaveLength(40);
    expect(xml.match(/<failure /g)).toHaveLength(failed);
    expect(xml.match(/<skipped /g)).toHaveLength(skipped);
    expect(xml).toContain("Fix:");
    expect(xml).toContain("</testsuites>\n");

    const shorthand = capture();
    expect(await runCli(["audit", healthyFile, "--junit"], shorthand.io)).toBe(0);
    const healthyXml = shorthand.out();
    const healthySkipped = auditHtml(HEALTHY_HTML).checks.filter((check) => check.status === "skip").length;
    expect(healthyXml).toContain(
      `<testsuites name="ShopGrade" tests="40" failures="0" errors="0" skipped="${healthySkipped}">`,
    );
    expect(healthyXml.match(/<testcase /g)).toHaveLength(40);
    expect(healthyXml).not.toContain("<failure ");
  });

  it("escapes XML attribute/text characters and strips invalid control characters", () => {
    const base = auditHtml(WEAK_HTML, { url: "https://store.example/" });
    const withSpecial: AuditReport = {
      ...base,
      checks: base.checks.map((check, index) =>
        index === 0
          ? {
              ...check,
              status: "fail",
              summary: 'Bad \u0001 title & <Sale> "quoted"',
              recommendation: "Use <title> & escape 'quotes'",
              evidence: [{ label: 'Label "x"', value: "A & B <tag>" }],
            }
          : check,
      ),
    };
    const xml = renderJunit([{ report: withSpecial }]);
    expect(xml).toContain("Bad  title &amp; &lt;Sale&gt; &quot;quoted&quot;");
    expect(xml).toContain("Use &lt;title&gt; &amp; escape 'quotes'");
    expect(xml).toContain("A &amp; B &lt;tag&gt;");
    expect(xml).not.toContain("<Sale>");
    expect(xml).not.toContain("\u0001");
    const sarif = JSON.parse(renderSarif([{ report: withSpecial }])) as {
      runs: Array<{ results: Array<{ message: { text: string } }> }>;
    };
    expect(sarif.runs[0]!.results[0]!.message.text).toContain('Bad \u0001 title & <Sale> "quoted"');
  });
});

describe("CLI crawl", () => {
  it("discovers sitemap and same-origin links, respects depth/max-pages and aggregates results", async () => {
    const site = mockSite(mainRoutes());
    const { io, out, err } = capture({ fetchImpl: site.fetchImpl });
    const code = await runCli(["crawl", START_URL, "--json", "--max-pages", "10", "--depth", "2"], io);
    expect(code, err()).toBe(0);
    expect(err()).toBe("");
    const result = JSON.parse(out()) as {
      schemaVersion: number;
      engineVersion: string;
      startUrl: string;
      pageCount: number;
      failedCount: number;
      averageScore: number;
      grade: string;
      confidence: number;
      categories: Array<{ category: string; score: number | null; label: string; checks: { total: number } }>;
      summary: { passed: number; warnings: number; failed: number; skipped: number };
      pages: Array<{ url: string; finalUrl: string; status: number; report: AuditReport }>;
      failed: unknown[];
    };
    expect(result.schemaVersion).toBe(1);
    expect(result.engineVersion).toBe("1.1.0");
    expect(result.startUrl).toBe(START_URL);
    expect(result.pageCount).toBe(5);
    expect(result.failedCount).toBe(0);
    expect(result.failed).toEqual([]);
    expect(result.pages.map((entry) => entry.url)).toEqual([
      "https://crawl.example/",
      "https://crawl.example/products/b",
      "https://crawl.example/products/a",
      "https://crawl.example/collections/all",
      "https://crawl.example/pages/contact",
    ]);
    expect(site.calls).toEqual([
      "https://crawl.example/",
      "https://crawl.example/sitemap.xml",
      "https://crawl.example/products/b",
      "https://crawl.example/products/a",
      "https://crawl.example/collections/all",
      "https://crawl.example/pages/contact",
    ]);
    expect(site.calls.some((url) => url.includes("other.example"))).toBe(false);
    expect(site.calls.some((url) => url.includes("too-deep"))).toBe(false);
    expect(site.calls.some((url) => url.includes("/cart"))).toBe(false);
    expect(site.calls.some((url) => url.includes("theme.js"))).toBe(false);
    expect(site.calls.some((url) => url.includes("guide.pdf"))).toBe(false);

    for (const entry of result.pages) {
      expect(entry.report.mode).toBe("live");
      expect(entry.report.checks).toHaveLength(40);
      expect(entry.report.url).toBe(entry.url);
      expect(entry.status).toBe(200);
    }
    const reports = result.pages.map((entry) => entry.report);
    const expectedAverage = Math.round(reports.reduce((sum, report) => sum + report.score.overall, 0) / reports.length);
    expect(result.averageScore).toBe(expectedAverage);
    expect(result.grade).toBe(gradeFromScore(expectedAverage));
    expect(result.categories).toHaveLength(6);
    expect(result.categories.map((category) => category.category)).toEqual([
      "performance",
      "seo",
      "content",
      "accessibility",
      "shopify",
      "trust",
    ]);
    for (const category of result.categories) {
      const scores = reports
        .map((report) => report.score.categories.find((item) => item.category === category.category)?.score ?? null)
        .filter((score): score is number => score !== null);
      expect(category.score).toBe(Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length));
      expect(category.checks.total).toBe(reports.length * reports[0]!.score.categories.find((item) => item.category === category.category)!.checks.total);
    }
    expect(result.summary.passed).toBe(reports.reduce((sum, report) => sum + report.summary.passed, 0));
    expect(result.summary.warnings).toBe(reports.reduce((sum, report) => sum + report.summary.warnings, 0));
    expect(result.summary.failed).toBe(reports.reduce((sum, report) => sum + report.summary.failed, 0));
    expect(result.summary.skipped).toBe(reports.reduce((sum, report) => sum + report.summary.skipped, 0));
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.confidence).toBeLessThanOrEqual(1);
  });

  it("honors --depth 0 and --max-pages", async () => {
    const depthZero = mockSite(mainRoutes());
    const zero = capture({ fetchImpl: depthZero.fetchImpl });
    expect(await runCli(["crawl", START_URL, "--json", "--depth", "0"], zero.io)).toBe(0);
    const zeroResult = JSON.parse(zero.out()) as { pageCount: number; pages: Array<{ url: string }> };
    expect(zeroResult.pageCount).toBe(1);
    expect(zeroResult.pages[0]?.url).toBe(START_URL);
    expect(depthZero.calls).toEqual([START_URL]);

    const limited = mockSite(mainRoutes());
    const one = capture({ fetchImpl: limited.fetchImpl });
    expect(await runCli(["crawl", START_URL, "--json", "--max-pages", "2", "--depth", "2"], one.io)).toBe(0);
    const limitedResult = JSON.parse(one.out()) as { pageCount: number; pages: Array<{ url: string }> };
    expect(limitedResult.pageCount).toBe(2);
    expect(limitedResult.pages.map((entry) => entry.url)).toEqual([
      "https://crawl.example/",
      "https://crawl.example/products/b",
    ]);
    expect(limited.calls).toEqual([START_URL, "https://crawl.example/sitemap.xml", "https://crawl.example/products/b"]);
  });

  it("renders human, Markdown, SARIF and JUnit crawl output and writes files", async () => {
    const markdown = capture({ fetchImpl: mockSite(mainRoutes()).fetchImpl });
    expect(await runCli(["crawl", START_URL, "--markdown", "--max-pages", "3"], markdown.io)).toBe(0);
    expect(markdown.out()).toContain("# ShopGrade crawl: https://crawl.example/");
    expect(markdown.out()).toContain("## Pages");
    expect(markdown.out()).toContain("## Category averages");
    expect(markdown.out()).toContain("| https://crawl.example/ |");
    expect(markdown.out()).toContain("| Content & links |");

    const human = capture({ fetchImpl: mockSite(mainRoutes()).fetchImpl });
    expect(await runCli(["crawl", START_URL, "--max-pages", "2"], human.io)).toBe(0);
    expect(human.out()).toContain("ShopGrade crawl");
    expect(human.out()).toContain("Category averages");
    expect(human.out()).toContain("https://crawl.example/products/b");

    const sarif = capture({ fetchImpl: mockSite(mainRoutes()).fetchImpl });
    expect(await runCli(["crawl", START_URL, "--format", "sarif", "--max-pages", "2"], sarif.io)).toBe(0);
    const sarifLog = JSON.parse(sarif.out()) as {
      version: string;
      runs: Array<{
        tool: { driver: { rules: Array<{ id: string }> } };
        results: Array<{ locations: Array<{ physicalLocation: { artifactLocation: { uri: string } } }> }>;
      }>;
    };
    expect(sarifLog.version).toBe("2.1.0");
    expect(sarifLog.runs[0]?.tool.driver.rules).toHaveLength(40);
    for (const result of sarifLog.runs[0]!.results) {
      expect(["https://crawl.example/", "https://crawl.example/products/b"]).toContain(
        result.locations[0]?.physicalLocation.artifactLocation.uri,
      );
    }

    const junit = capture({ fetchImpl: mockSite(mainRoutes()).fetchImpl });
    expect(await runCli(["crawl", START_URL, "--junit", "--max-pages", "2"], junit.io)).toBe(0);
    expect(junit.out()).toContain('<testsuites name="ShopGrade" tests="80"');
    expect(junit.out()).toContain('name="https://crawl.example/ :: ');
    expect(junit.out()).toContain('name="https://crawl.example/products/b :: ');

    const file = path.join(dir, "crawl.json");
    const toFile = capture({ fetchImpl: mockSite(mainRoutes()).fetchImpl });
    expect(await runCli(["crawl", START_URL, "--json", "--max-pages", "2", "-o", file], toFile.io)).toBe(0);
    expect(toFile.out()).toBe("");
    expect(toFile.err()).toContain(`Crawl report written to ${file}`);
    const written = JSON.parse(await readFile(file, "utf8")) as { pageCount: number };
    expect(written.pageCount).toBe(2);
  });

  it("tolerates individual page failures and reports them in JSON and Markdown", async () => {
    const routes: Record<string, MockRoute> = {
      [START_URL]: {
        body: page("Tolerant home", `<a href="/broken">Broken</a><a href="/products/ok">OK</a>`),
      },
      "https://crawl.example/broken": { status: 500, body: "Server error" },
      "https://crawl.example/products/ok": { body: page("Working product", "<p>In stock</p>") },
    };
    const site = mockSite(routes);
    const { io, out, err } = capture({ fetchImpl: site.fetchImpl });
    const code = await runCli(["crawl", START_URL, "--json", "--depth", "1"], io);
    expect(code, err()).toBe(0);
    expect(err()).toBe("");
    const result = JSON.parse(out()) as {
      pageCount: number;
      failedCount: number;
      failed: Array<{ url: string; error: string }>;
      pages: Array<{ url: string }>;
    };
    expect(result.pageCount).toBe(2);
    expect(result.failedCount).toBe(1);
    expect(result.failed[0]?.url).toBe("https://crawl.example/broken");
    expect(result.failed[0]?.error).toContain("HTTP 500");
    expect(result.pages.map((entry) => entry.url)).toEqual([START_URL, "https://crawl.example/products/ok"]);

    const markdown = capture({ fetchImpl: mockSite(routes).fetchImpl });
    expect(await runCli(["crawl", START_URL, "--markdown", "--depth", "1"], markdown.io)).toBe(0);
    expect(markdown.out()).toContain("## Failed pages");
    expect(markdown.out()).toContain(
      "- https://crawl.example/broken: crawl.example responded with HTTP 500 Internal Server Error.",
    );
  });

  it("ignores a missing sitemap and fails cleanly when no page can be crawled", async () => {
    const noSitemap = mockSite({
      [START_URL]: { body: page("No sitemap", `<a href="/products/a">Product A</a>`) },
      "https://crawl.example/products/a": { body: page("Product A", "<p>Details</p>") },
    });
    const { io, out, err } = capture({ fetchImpl: noSitemap.fetchImpl });
    expect(await runCli(["crawl", START_URL, "--json", "--depth", "1"], io)).toBe(0);
    expect(err()).toBe("");
    const result = JSON.parse(out()) as { pageCount: number; failedCount: number; pages: Array<{ url: string }> };
    expect(result.pageCount).toBe(2);
    expect(result.failedCount).toBe(0);
    expect(result.pages.map((entry) => entry.url)).toEqual([START_URL, "https://crawl.example/products/a"]);

    const down = mockSite({ [START_URL]: { status: 503, statusText: "Service Unavailable", body: "Down" } });
    const failed = capture({ fetchImpl: down.fetchImpl });
    expect(await runCli(["crawl", START_URL], failed.io)).toBe(1);
    expect(failed.out()).toBe("");
    expect(failed.err()).toContain("Crawl failed");
    expect(failed.err()).toContain("HTTP 503");
  });

  it("applies crawl CI gates against the average score, skip ratio and high-impact failures", async () => {
    const weak = mockSite({ [START_URL]: { body: WEAK_HTML } });
    const minScore = capture({ fetchImpl: weak.fetchImpl });
    expect(await runCli(["crawl", START_URL, "--json", "--max-pages", "1", "--min-score", "100"], minScore.io)).toBe(2);
    expect(minScore.err()).toContain("Gate failed: average score");
    expect(JSON.parse(minScore.out()).pageCount).toBe(1);

    const skip = capture({ fetchImpl: mockSite({ [START_URL]: { body: WEAK_HTML } }).fetchImpl });
    expect(await runCli(["crawl", START_URL, "--json", "--max-pages", "1", "--max-skip-ratio", "0.01"], skip.io)).toBe(2);
    expect(skip.err()).toContain("skipped check weight");

    const failOn = capture({ fetchImpl: mockSite({ [START_URL]: { body: WEAK_HTML } }).fetchImpl });
    expect(await runCli(["crawl", START_URL, "--json", "--max-pages", "1", "--fail-on", "high"], failOn.io)).toBe(2);
    expect(failOn.err()).toContain("high-or-higher impact checks failed");

    const healthy = capture({ fetchImpl: mockSite({ [START_URL]: { body: HEALTHY_HTML } }).fetchImpl });
    const code = await runCli(
      ["crawl", START_URL, "--json", "--max-pages", "1", "--min-score", "100", "--fail-on", "low", "--max-skip-ratio", "1"],
      healthy.io,
    );
    expect(code, healthy.err()).toBe(0);
    expect(healthy.err()).toBe("");
  });

  it("crawls through --proxy with a single POST when max-pages is 1", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response(
        JSON.stringify({
          url: START_URL,
          status: 200,
          html: page("Proxy page", "<p>Fetched via proxy</p>"),
          headers: { "content-type": "text/html" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const { io, out, err } = capture({ fetchImpl });
    const code = await runCli(["crawl", START_URL, "--proxy", "https://api.shopgrade.dev", "--max-pages", "1", "--json"], io);
    expect(code, err()).toBe(0);
    expect(calls).toEqual([{ url: "https://api.shopgrade.dev/api/fetch-store", body: { url: START_URL } }]);
    const result = JSON.parse(out()) as { pageCount: number; pages: Array<{ report: AuditReport }> };
    expect(result.pageCount).toBe(1);
    expect(result.pages[0]?.report.url).toBe(START_URL);
  });
});

function reportFor(html: string, id: string, url = "https://compare.example/collections/all", now = 1_700_000_000_000): AuditReport {
  const report = auditHtml(html, { url, mode: "snapshot", now });
  return { ...report, id };
}

describe("CLI compare", () => {
  let beforeFile = "";
  let afterFile = "";
  let beforeReport: AuditReport;
  let afterReport: AuditReport;

  beforeAll(async () => {
    beforeReport = reportFor(WEAK_HTML, "aud_before", "https://compare.example/collections/all", 1_700_000_000_000);
    afterReport = reportFor(HEALTHY_HTML, "aud_after", "https://compare.example/collections/all", 1_700_000_100_000);
    beforeFile = path.join(dir, "before.json");
    afterFile = path.join(dir, "after.json");
    await writeFile(beforeFile, JSON.stringify(beforeReport), "utf8");
    await writeFile(afterFile, JSON.stringify(afterReport), "utf8");
  });

  it("compares scores, categories and checks as JSON", async () => {
    const { io, out, err } = capture();
    const code = await runCli(["compare", beforeFile, afterFile, "--json"], io);
    expect(code, err()).toBe(0);
    expect(err()).toBe("");
    const result = JSON.parse(out()) as {
      before: { reportId: string; overall: number; grade: string };
      after: { reportId: string; overall: number; grade: string };
      overall: { before: number; after: number; delta: number; change: string };
      categories: Array<{ category: string; label: string; before: number | null; after: number | null; delta: number | null; change: string }>;
      checks: {
        improved: Array<{ id: string; before: string; after: string; change: string; title: string }>;
        regressed: unknown[];
        added: unknown[];
        removed: unknown[];
        unchanged: unknown[];
      };
      summary: { improved: number; regressed: number; added: number; removed: number; unchanged: number };
    };
    expect(result.before).toMatchObject({ reportId: "aud_before", overall: beforeReport.score.overall, grade: beforeReport.score.grade });
    expect(result.after).toMatchObject({ reportId: "aud_after", overall: afterReport.score.overall, grade: afterReport.score.grade });
    expect(result.overall).toEqual({
      before: beforeReport.score.overall,
      after: afterReport.score.overall,
      delta: afterReport.score.overall - beforeReport.score.overall,
      change: "improved",
    });
    expect(result.categories).toHaveLength(6);
    const perfBefore = beforeReport.score.categories.find((category) => category.category === "performance")!.score!;
    const perfAfter = afterReport.score.categories.find((category) => category.category === "performance")!.score!;
    expect(result.categories[0]).toEqual({
      category: "performance",
      label: "Performance",
      before: perfBefore,
      after: perfAfter,
      delta: perfAfter - perfBefore,
      change: perfAfter > perfBefore ? "improved" : perfAfter < perfBefore ? "regressed" : "unchanged",
    });
    const improvedIds = result.checks.improved.map((entry) => entry.id);
    expect(improvedIds).toContain("seo.title");
    expect(improvedIds).toContain("a11y.document-lang");
    expect(improvedIds).toContain("content.schema-coverage");
    expect(improvedIds).toContain("perf.render-blocking");
    const titleChange = result.checks.improved.find((entry) => entry.id === "seo.title")!;
    expect(titleChange).toMatchObject({ before: "fail", after: "pass", change: "improved" });
    expect(result.checks.regressed).toEqual([]);
    expect(result.checks.added).toEqual([]);
    expect(result.checks.removed).toEqual([]);
    expect(result.summary.improved).toBe(result.checks.improved.length);
    expect(result.summary.regressed).toBe(0);
    expect(result.summary.unchanged).toBe(result.checks.unchanged.length);
    expect(result.summary.improved + result.summary.unchanged).toBe(40);
  });

  it("renders human and Markdown comparisons and writes files", async () => {
    const human = capture();
    expect(await runCli(["compare", beforeFile, afterFile], human.io)).toBe(0);
    expect(human.out()).toContain("ShopGrade compare compare.example");
    expect(human.out()).toContain("Overall");
    expect(human.out()).toContain("IMPROVED");
    expect(human.out()).toContain("Categories");
    expect(human.out()).toContain("Accessibility");
    expect(human.out()).toContain("Improved");

    const markdown = capture();
    expect(await runCli(["compare", beforeFile, afterFile, "--markdown"], markdown.io)).toBe(0);
    expect(markdown.out()).toContain("# ShopGrade comparison: compare.example");
    expect(markdown.out()).toContain("**Overall change:**");
    expect(markdown.out()).toContain("## Category changes");
    expect(markdown.out()).toContain("| Accessibility |");
    expect(markdown.out()).toContain("## Improved checks");
    expect(markdown.out()).toContain("**FAIL → PASS**");
    expect(markdown.out()).toContain("`seo.title`");

    const outFile = path.join(dir, "compare.md");
    const toFile = capture();
    expect(await runCli(["compare", beforeFile, afterFile, "--markdown", "-o", outFile], toFile.io)).toBe(0);
    expect(toFile.out()).toBe("");
    expect(toFile.err()).toContain(`Comparison written to ${outFile}`);
    expect(await readFile(outFile, "utf8")).toContain("# ShopGrade comparison: compare.example");
  });

  it("detects regressions and enforces --fail-on-regression and --min-score", async () => {
    const reverse = capture();
    const code = await runCli(["compare", afterFile, beforeFile, "--json", "--fail-on-regression"], reverse.io);
    expect(code).toBe(2);
    const result = JSON.parse(reverse.out()) as {
      overall: { delta: number; change: string };
      categories: Array<{ category: string; change: string; delta: number | null }>;
      checks: { regressed: Array<{ id: string; before: string; after: string }>; improved: unknown[] };
    };
    expect(result.overall.change).toBe("regressed");
    expect(result.overall.delta).toBeLessThan(0);
    expect(result.categories.some((category) => category.change === "regressed")).toBe(true);
    expect(result.checks.improved).toEqual([]);
    expect(result.checks.regressed.map((entry) => entry.id)).toContain("seo.title");
    expect(result.checks.regressed.find((entry) => entry.id === "seo.title")).toMatchObject({ before: "pass", after: "fail" });
    expect(reverse.err()).toContain("Gate failed: overall score regressed");
    expect(reverse.err()).toContain("Gate failed:");
    expect(reverse.err()).toContain("checks regressed");

    const humanRegressed = capture();
    expect(await runCli(["compare", afterFile, beforeFile, "--md"], humanRegressed.io)).toBe(0);
    expect(humanRegressed.out()).toContain("## Regressed checks");
    expect(humanRegressed.out()).toContain("**PASS → FAIL**");

    const noFlag = capture();
    expect(await runCli(["compare", afterFile, beforeFile, "--json"], noFlag.io)).toBe(0);
    expect(noFlag.err()).toBe("");

    const minScoreFail = capture();
    expect(await runCli(["compare", afterFile, beforeFile, "--json", "--min-score", "100"], minScoreFail.io)).toBe(2);
    expect(minScoreFail.err()).toContain("Gate failed: after overall score");
    expect(minScoreFail.err()).toContain("below --min-score 100");

    const minScorePass = capture();
    expect(await runCli(["compare", beforeFile, afterFile, "--json", "--fail-on-regression", "--min-score", "100"], minScorePass.io)).toBe(0);
    expect(minScorePass.err()).toBe("");
  });

  it("handles identical reports, added/removed checks and tolerates skipped statuses", async () => {
    const same = capture();
    expect(await runCli(["compare", beforeFile, beforeFile, "--json", "--fail-on-regression"], same.io)).toBe(0);
    const sameResult = JSON.parse(same.out()) as {
      overall: { delta: number; change: string };
      summary: { improved: number; regressed: number; added: number; removed: number; unchanged: number };
    };
    expect(sameResult.overall).toMatchObject({ delta: 0, change: "unchanged" });
    expect(sameResult.summary).toMatchObject({ improved: 0, regressed: 0, added: 0, removed: 0, unchanged: 40 });

    const passCheck = afterReport.checks.find((check) => check.status === "pass")!;
    const edited = {
      ...afterReport,
      checks: [
        ...afterReport.checks.filter((check) => check.id !== passCheck.id),
        { ...passCheck, id: "custom.extra", title: "Custom extra check" },
      ],
    };
    const editedFile = path.join(dir, "edited.json");
    await writeFile(editedFile, JSON.stringify(edited), "utf8");
    const added = capture();
    expect(await runCli(["compare", afterFile, editedFile, "--json"], added.io)).toBe(0);
    const addedResult = JSON.parse(added.out()) as {
      checks: { added: Array<{ id: string; before: string | null; after: string; change: string }>; removed: Array<{ id: string; before: string; after: string | null; change: string }> };
      summary: { added: number; removed: number };
    };
    expect(addedResult.summary.added).toBe(1);
    expect(addedResult.summary.removed).toBe(1);
    expect(addedResult.checks.added[0]).toMatchObject({ id: "custom.extra", before: null, after: "pass", change: "added" });
    expect(addedResult.checks.removed[0]).toMatchObject({ id: passCheck.id, after: null, change: "removed" });
  });

  it("returns exit code 1 with clear messages for missing or invalid report files", async () => {
    const missing = capture();
    expect(await runCli(["compare", path.join(dir, "nope.json"), afterFile], missing.io)).toBe(1);
    expect(missing.err()).toContain("Comparison failed: Report file not found");

    const badJsonFile = path.join(dir, "bad.json");
    await writeFile(badJsonFile, "{ not json", "utf8");
    const badJson = capture();
    expect(await runCli(["compare", badJsonFile, afterFile], badJson.io)).toBe(1);
    expect(badJson.err()).toContain("Comparison failed:");
    expect(badJson.err()).toContain("is not valid JSON");

    const wrongShapeFile = path.join(dir, "wrong.json");
    await writeFile(wrongShapeFile, JSON.stringify({ hello: "world" }), "utf8");
    const wrongShape = capture();
    expect(await runCli(["compare", beforeFile, wrongShapeFile], wrongShape.io)).toBe(1);
    expect(wrongShape.err()).toContain("is not a ShopGrade audit report JSON file");

    const unreadable = capture({
      readFileImpl: async () => {
        throw new Error("permission denied");
      },
    });
    expect(await runCli(["compare", beforeFile, afterFile], unreadable.io)).toBe(1);
    expect(unreadable.err()).toContain("Could not read");
  });
});
