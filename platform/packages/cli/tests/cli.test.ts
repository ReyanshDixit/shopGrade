import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CliUsageError, parseArgs } from "../src/args";
import { fetchHtmlDirect, fetchHtmlViaProxy } from "../src/fetcher";
import { evaluateGates } from "../src/output";
import { runCli, type CliIo } from "../src/runner";
import { auditHtml } from "@shopgrade/core";

const HEALTHY_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Northwind Goods | Everyday essentials, graded better</title>
  <meta name="description" content="Shop verified everyday essentials at Northwind Goods with honest prices, live stock counts and free delivery over $75.">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="https://northwind.example/collections/all">
  <meta property="og:title" content="Northwind Goods">
  <meta property="og:description" content="Everyday essentials, graded better.">
  <meta property="og:image" content="https://cdn.shopify.com/s/files/og-cover.jpg">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="stylesheet" href="https://cdn.shopify.com/s/files/1/0001/theme.css">
  <script>Shopify.theme = {"name":"Dawn","id":135871465569,"role":"main"}; Shopify.routes = {root:"/"}; Shopify.loadFeatures([{name:"consent-tracking-api",version:"0.1"}], function(){});</script>
  <script src="https://cdn.shopify.com/s/files/1/0001/theme.js" defer></script>
  <script src="https://static.klaviyo.com/onsite/js/klaviyo.js" defer></script>
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Northwind Goods","url":"https://northwind.example"},{"@type":"Product","name":"Everyday Tote","brand":{"@type":"Brand","name":"Northwind"},"offers":{"@type":"Offer","price":"48.00","priceCurrency":"USD","availability":"https://schema.org/InStock"}}]}</script>
</head>
<body>
  <div id="shopify-section-header" class="shopify-section"><a href="/collections/all">Shop all</a><a href="/collections/new">New arrivals</a><a href="/products/everyday-tote">Everyday tote</a><a href="/pages/about">Our story</a></div>
  <main>
    <h1>Everyday essentials, graded better</h1>
    <img src="https://cdn.shopify.com/s/files/hero.webp" width="1200" height="800" alt="Northwind seasonal collection">
    <img src="https://cdn.shopify.com/s/files/tote.webp" width="600" height="600" alt="Everyday tote in forest green" loading="lazy">
    <a href="/pages/contact">Contact us</a><a href="/collections/gifts">Gift ideas</a>
  </main>
  <footer><a href="/policies/privacy-policy">Privacy policy</a><a href="/policies/terms-of-service">Terms of service</a></footer>
</body>
</html>`;

const WEAK_HTML = `<!doctype html>
<html>
<head>
  <meta name="robots" content="noindex">
  <script src="https://connect.facebook.net/en_US/fbevents.js"></script>
  <script src="https://static.klaviyo.com/onsite/js/klaviyo.js"></script>
  <script src="https://static.hotjar.com/c/hotjar-1.js"></script>
  <link rel="stylesheet" href="http://cdn.shopify.com/s/files/theme.css">
</head>
<body><h1>Sale</h1><img src="https://cdn.shopify.com/s/files/banner.jpg"><p>Big savings.</p></body>
</html>`;

let dir = "";
let healthyFile = "";
let weakFile = "";

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "shopgrade-cli-"));
  healthyFile = path.join(dir, "healthy.html");
  weakFile = path.join(dir, "weak.html");
  await writeFile(healthyFile, HEALTHY_HTML, "utf8");
  await writeFile(weakFile, WEAK_HTML, "utf8");
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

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

describe("CLI argument parsing", () => {
  it("parses an audit command with all flags", () => {
    const parsed = parseArgs(
      ["audit", "https://store.example/", "--json", "-o", "report.json", "--min-score", "80", "--max-skip-ratio", "0.25", "--fail-on", "high", "--timeout", "30", "--proxy", "https://api.shopgrade.dev/", "--no-color"],
      {},
      true,
    );
    expect(parsed).toMatchObject({
      command: "audit",
      target: "https://store.example/",
      format: "json",
      outputPath: "report.json",
      minScore: 80,
      maxConfidenceDrop: 0.25,
      failOn: "high",
      timeoutMs: 30_000,
      proxyUrl: "https://api.shopgrade.dev",
      color: false,
    });
  });

  it("returns help and version commands", () => {
    expect(parseArgs(["--help"], {}, false)).toEqual({ command: "help" });
    expect(parseArgs(["help"], {}, false)).toEqual({ command: "help" });
    expect(parseArgs(["--version"], {}, false)).toEqual({ command: "version" });
    expect(parseArgs(["version"], {}, false)).toEqual({ command: "version" });
  });

  it("defaults to human output and reads SHOPGRADE_PROXY_URL", () => {
    const parsed = parseArgs(["audit", "snapshot.html"], { SHOPGRADE_PROXY_URL: "http://localhost:4318/" }, false);
    expect(parsed).toMatchObject({ format: "human", proxyUrl: "http://localhost:4318", minScore: null, failOn: null });
  });

  it("rejects missing targets, unknown commands, options and out-of-range gates", () => {
    expect(() => parseArgs([], {}, false)).toThrow(CliUsageError);
    expect(() => parseArgs(["audit"], {}, false)).toThrow(/Missing audit target/);
    expect(() => parseArgs(["scan", "https://x.example"], {}, false)).toThrow(/Unknown command/);
    expect(() => parseArgs(["audit", "a.html", "b.html"], {}, false)).toThrow(/extra argument/);
    expect(() => parseArgs(["audit", "a.html", "--min-score", "140"], {}, false)).toThrow(/between 0 and 100/);
    expect(() => parseArgs(["audit", "a.html", "--max-skip-ratio", "-0.1"], {}, false)).toThrow(/between 0 and 1/);
    expect(() => parseArgs(["audit", "a.html", "--fail-on", "meh"], {}, false)).toThrow(/critical, high, medium, low/);
    expect(() => parseArgs(["audit", "a.html", "--timeout", "0"], {}, false)).toThrow(/between 1 and 120/);
    expect(() => parseArgs(["audit", "a.html", "--proxy", "ftp://x"], {}, false)).toThrow(/http/);
    expect(() => parseArgs(["audit", "a.html", "--bogus"], {}, false)).toThrow(/Unknown option/);
    expect(() => parseArgs(["audit", "a.html", "--min-score"], {}, false)).toThrow(/requires a value/);
  });
});

describe("CLI commands", () => {
  it("prints help and version", async () => {
    const help = capture();
    expect(await runCli(["--help"], help.io)).toBe(0);
    expect(help.out()).toContain("Usage");
    expect(help.out()).toContain("shopgrade audit <url | file.html | -> [options]");
    expect(help.out()).toContain("--min-score");
    const version = capture();
    expect(await runCli(["--version"], version.io)).toBe(0);
    expect(version.out()).toBe("1.0.0\n");
  });

  it("audits a local HTML snapshot and prints a human summary", async () => {
    const { io, out, err } = capture();
    const code = await runCli(["audit", healthyFile], io);
    expect(code).toBe(0);
    expect(err()).toBe("");
    expect(out()).toContain("HTML snapshot");
    expect(out()).toContain("Grade A");
    expect(out()).toMatch(/confidence \d+%/);
    expect(out()).toContain("mode snapshot");
    expect(out()).toContain("Top fixes");
  });

  it("emits JSON that can be parsed and consumed by CI", async () => {
    const { io, out } = capture();
    const code = await runCli(["audit", healthyFile, "--json"], io);
    expect(code).toBe(0);
    const report = JSON.parse(out()) as { schemaVersion: number; engineVersion: string; mode: string; score: { overall: number; grade: string }; checks: unknown[] };
    expect(report.schemaVersion).toBe(1);
    expect(report.engineVersion).toBe("1.0.0");
    expect(report.mode).toBe("snapshot");
    expect(report.checks.length).toBe(28);
    expect(report.score.grade).toBe("A");
  });

  it("emits Markdown reports", async () => {
    const { io, out } = capture();
    const code = await runCli(["audit", weakFile, "--markdown"], io);
    expect(code).toBe(0);
    expect(out()).toContain("# ShopGrade audit: HTML snapshot");
    expect(out()).toContain("**Overall score:**");
    expect(out()).toContain("## Category scores");
    expect(out()).toMatch(/\*\*Fix:\*\*/);
  });

  it("writes the chosen output format to a file and keeps stdout clean", async () => {
    const outFile = path.join(dir, "report.md");
    const { io, out, err } = capture();
    const code = await runCli(["audit", healthyFile, "--markdown", "-o", outFile], io);
    expect(code).toBe(0);
    expect(out()).toBe("");
    expect(err()).toContain(`Report written to ${outFile}`);
    const written = await readFile(outFile, "utf8");
    expect(written).toContain("# ShopGrade audit: HTML snapshot");
    expect(written.endsWith("\n")).toBe(true);
  });

  it("reads HTML snapshots from stdin", async () => {
    const { io, out } = capture({ readStdin: async () => WEAK_HTML });
    const code = await runCli(["audit", "-", "--json"], io);
    expect(code).toBe(0);
    const report = JSON.parse(out()) as { mode: string; score: { overall: number; grade: string } };
    expect(report.mode).toBe("snapshot");
    expect(report.score.grade).not.toBe("A");
  });

  it("fetches live URLs directly and includes response headers in trust checks", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("https://northwind.example/collections/all?utm_source=cli&email=private@example.com#top");
      return new Response(HEALTHY_HTML, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": "default-src 'self' https://cdn.shopify.com",
          "strict-transport-security": "max-age=31536000",
          "x-content-type-options": "nosniff",
          "x-frame-options": "SAMEORIGIN",
          "referrer-policy": "strict-origin-when-cross-origin",
          "permissions-policy": "camera=()",
        },
      });
    }) as unknown as typeof fetch;
    const { io, out, err } = capture({ fetchImpl });
    const code = await runCli(["audit", "https://northwind.example/collections/all?utm_source=cli&email=private@example.com#top", "--json"], io);
    expect(code, err()).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const report = JSON.parse(out()) as { mode: string; url: string; host: string; score: { grade: string }; checks: Array<{ id: string; status: string }> };
    expect(report.mode).toBe("live");
    expect(report.url).toBe("https://northwind.example/collections/all");
    expect(report.host).toBe("northwind.example");
    expect(out()).not.toContain("private@example.com");
    expect(report.checks.find((check) => check.id === "trust.https")?.status).toBe("pass");
  });

  it("uses the backend proxy when --proxy is set", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.shopgrade.dev/api/fetch-store");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({ url: "https://northwind.example/" });
      return new Response(
        JSON.stringify({ url: "https://northwind.example/collections/all", status: 200, html: HEALTHY_HTML, headers: { "content-type": "text/html" } }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;
    const { io, out } = capture({ fetchImpl });
    const code = await runCli(["audit", "https://northwind.example/", "--proxy", "https://api.shopgrade.dev", "--json"], io);
    expect(code).toBe(0);
    const report = JSON.parse(out());
    expect(report.mode).toBe("live");
    expect(report.url).toBe("https://northwind.example/collections/all");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("applies CI gates with exit code 2 and explains each failure on stderr", async () => {
    const scoreGate = capture();
    expect(await runCli(["audit", weakFile, "--json", "--min-score", "95"], scoreGate.io)).toBe(2);
    expect(scoreGate.err()).toContain("Gate failed: overall score");
    expect(JSON.parse(scoreGate.out()).checks.length).toBe(28);

    const skipGate = capture();
    expect(await runCli(["audit", healthyFile, "--json", "--max-skip-ratio", "0.1"], skipGate.io)).toBe(2);
    expect(skipGate.err()).toContain("skipped check weight");

    const failGate = capture();
    expect(await runCli(["audit", weakFile, "--json", "--fail-on", "high"], failGate.io)).toBe(2);
    expect(failGate.err()).toContain("high-or-higher impact");

    const passing = capture();
    expect(await runCli(["audit", healthyFile, "--json", "--min-score", "80", "--fail-on", "high"], passing.io)).toBe(0);
    expect(passing.err()).toBe("");
  });

  it("returns exit code 1 for usage errors, missing files, empty stdin and bad schemes", async () => {
    const usage = capture();
    expect(await runCli(["audit", "--bogus"], usage.io)).toBe(1);
    expect(usage.err()).toContain("Unknown option");
    expect(usage.err()).toContain("shopgrade --help");

    const missing = capture();
    expect(await runCli(["audit", path.join(dir, "nope.html")], missing.io)).toBe(1);
    expect(missing.err()).toContain("File not found");

    const empty = capture({ readStdin: async () => "   " });
    expect(await runCli(["audit", "-"], empty.io)).toBe(1);
    expect(empty.err()).toContain("No HTML was received on stdin");

    const scheme = capture();
    expect(await runCli(["audit", "ftp://example.com/store"], scheme.io)).toBe(1);
    expect(scheme.err()).toContain("Unsupported URL scheme");
  });

  it("reports network, HTTP and content-type failures cleanly", async () => {
    const timeoutFetch = (async () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    }) as typeof fetch;
    const timeout = capture({ fetchImpl: timeoutFetch });
    expect(await runCli(["audit", "https://slow.example", "--timeout", "1"], timeout.io)).toBe(1);
    expect(timeout.err()).toContain("timed out");

    const statusFetch = (async () => new Response("nope", { status: 503, statusText: "Service Unavailable" })) as typeof fetch;
    const status = capture({ fetchImpl: statusFetch });
    expect(await runCli(["audit", "https://down.example"], status.io)).toBe(1);
    expect(status.err()).toContain("HTTP 503");

    const jsonFetch = (async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
    const json = capture({ fetchImpl: jsonFetch });
    expect(await runCli(["audit", "https://api.example"], json.io)).toBe(1);
    expect(json.err()).toContain("instead of HTML");

    const proxyFetch = (async () =>
      new Response(JSON.stringify({ error: { code: "BLOCKED_ADDRESS", message: "Private addresses are blocked." } }), {
        status: 403,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    const proxy = capture({ fetchImpl: proxyFetch });
    expect(await runCli(["audit", "https://x.example", "--proxy", "https://api.shopgrade.dev"], proxy.io)).toBe(1);
    expect(proxy.err()).toContain("Private addresses are blocked.");
  });
});

describe("CLI helpers", () => {
  it("evaluates gate combinations directly", () => {
    const report = auditHtml(HEALTHY_HTML, { url: "https://northwind.example/", probe: { lcpMs: 1800, cls: 0.02, tbtMs: 50 } });
    expect(evaluateGates(report, { minScore: null, maxSkipRatio: null, failOn: null })).toEqual({ ok: true, reasons: [] });
    expect(evaluateGates(report, { minScore: 100, maxSkipRatio: 0, failOn: "critical" }).ok).toBe(false);
  });

  it("fetcher rejects invalid URLs, oversized bodies and broken proxy payloads", async () => {
    await expect(fetchHtmlDirect("not a url", { timeoutMs: 1000 })).rejects.toThrow(/not a valid URL/);
    await expect(fetchHtmlDirect("file:///etc/passwd", { timeoutMs: 1000 })).rejects.toThrow(/http/);
    const oversized = (async () =>
      new Response("x", { status: 200, headers: { "content-type": "text/html", "content-length": "999999999" } })) as typeof fetch;
    await expect(fetchHtmlDirect("https://big.example", { timeoutMs: 1000, fetchImpl: oversized })).rejects.toThrow(/larger than/);
    const brokenProxy = (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch;
    await expect(fetchHtmlViaProxy("https://store.example", "https://api.example", { timeoutMs: 1000, fetchImpl: brokenProxy })).rejects.toThrow(
      /did not include HTML/,
    );
  });
});
