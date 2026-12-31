import {
  auditHtml,
  categoryStatusFromScore,
  CATEGORY_ORDER,
  ENGINE_VERSION,
  gradeFromScore,
  redactUrl,
  snapshotFromHtml,
  type AuditCheckResult,
  type AuditReport,
  type CategoryScore,
  type CheckCategory,
  type Grade,
} from "@shopgrade/core";
import type { CrawlCommandOptions } from "./args";
import { FetchError, fetchHtmlDirect, fetchHtmlViaProxy, type FetchedPage } from "./fetcher";

export interface CrawlPage {
  url: string;
  finalUrl: string;
  status: number;
  report: AuditReport;
}

export interface CrawlFailedPage {
  url: string;
  error: string;
}

export interface CrawlReport {
  schemaVersion: 1;
  engineVersion: string;
  startUrl: string;
  crawledAt: string;
  settings: { maxPages: number; maxDepth: number };
  pageCount: number;
  failedCount: number;
  averageScore: number | null;
  grade: Grade | null;
  confidence: number;
  categories: CategoryScore[];
  summary: {
    passed: number;
    warnings: number;
    failed: number;
    skipped: number;
  };
  pages: CrawlPage[];
  failed: CrawlFailedPage[];
}

export interface CrawlIo {
  fetchImpl?: typeof fetch;
  now?: () => number;
}

const ASSET_EXTENSION =
  /\.(?:jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|cjs|json|xml|txt|pdf|zip|rar|gz|tgz|mp4|webm|mp3|wav|woff2?|ttf|otf|eot)(?:[?#]|$)/i;
const NON_PAGE_PATH = /^\/(?:cart|checkout|account|logout|search|wishlist|orders|customer_authentication)(?:\/|$)/i;
const SITEMAP_LOC = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;

/** Canonical form used only for deduplication and same-site checks. */
function normalizePageUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  parsed.hash = "";
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  }
  return parsed.href;
}

function isCrawlablePage(raw: string, startHost: string): boolean {
  const normalized = normalizePageUrl(raw);
  if (!normalized) return false;
  const parsed = new URL(normalized);
  if (parsed.hostname.toLowerCase() !== startHost) return false;
  if (ASSET_EXTENSION.test(parsed.pathname)) return false;
  if (NON_PAGE_PATH.test(parsed.pathname)) return false;
  return true;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseSitemapUrls(xml: string, startHost: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  SITEMAP_LOC.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SITEMAP_LOC.exec(xml)) !== null) {
    const raw = decodeXmlEntities(match[1] ?? "");
    if (!isCrawlablePage(raw, startHost)) continue;
    const normalized = normalizePageUrl(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    urls.push(normalized);
  }
  return urls;
}

async function fetchPage(url: string, options: CrawlCommandOptions, io: CrawlIo): Promise<FetchedPage> {
  const fetchOptions = { timeoutMs: options.timeoutMs, fetchImpl: io.fetchImpl };
  return options.proxyUrl
    ? fetchHtmlViaProxy(url, options.proxyUrl, fetchOptions)
    : fetchHtmlDirect(url, fetchOptions);
}

async function loadSitemapUrls(startUrl: URL, options: CrawlCommandOptions, io: CrawlIo, limit: number): Promise<string[]> {
  if (options.maxDepth < 1 || limit <= 0) return [];
  const sitemapUrl = new URL("/sitemap.xml", startUrl.origin).href;
  try {
    const page = await fetchPage(sitemapUrl, options, io);
    return parseSitemapUrls(page.html, startUrl.hostname.toLowerCase()).slice(0, limit);
  } catch {
    // sitemap.xml is optional discovery; a missing or blocked sitemap is not a crawl failure.
    return [];
  }
}

function averageCategoryScores(reports: readonly AuditReport[]): CategoryScore[] {
  const template = reports[0]?.score.categories ?? [];
  return CATEGORY_ORDER.map((category: CheckCategory, index) => {
    const base = template[index];
    const scores: number[] = [];
    let total = 0;
    let evaluated = 0;
    let passed = 0;
    let warnings = 0;
    let failed = 0;
    let skipped = 0;
    for (const report of reports) {
      const entry = report.score.categories.find((item) => item.category === category);
      if (!entry) continue;
      if (entry.score !== null) scores.push(entry.score);
      total += entry.checks.total;
      evaluated += entry.checks.evaluated;
      passed += entry.checks.passed;
      warnings += entry.checks.warnings;
      failed += entry.checks.failed;
      skipped += entry.checks.skipped;
    }
    const score = scores.length > 0 ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : null;
    return {
      category,
      label: base?.label ?? category,
      score,
      weight: base?.weight ?? 0,
      status: categoryStatusFromScore(score),
      checks: { total, evaluated, passed, warnings, failed, skipped },
    };
  });
}

function combineConfidence(reports: readonly AuditReport[]): number {
  let totalWeight = 0;
  let evaluatedWeight = 0;
  for (const report of reports) {
    for (const check of report.checks) {
      if (!Number.isFinite(check.weight) || check.weight <= 0) continue;
      totalWeight += check.weight;
      if (check.status !== "skip") evaluatedWeight += check.weight;
    }
  }
  if (totalWeight <= 0) return 0;
  return Math.round((evaluatedWeight / totalWeight) * 1000) / 1000;
}

/** Aggregates page reports into the crawl summary used by JSON, human and Markdown output. */
export function aggregateCrawl(
  pages: readonly CrawlPage[],
  failed: readonly CrawlFailedPage[],
  startUrl: string,
  settings: { maxPages: number; maxDepth: number },
  crawledAt: string,
): CrawlReport {
  const reports = pages.map((page) => page.report);
  const summary = { passed: 0, warnings: 0, failed: 0, skipped: 0 };
  for (const report of reports) {
    summary.passed += report.summary.passed;
    summary.warnings += report.summary.warnings;
    summary.failed += report.summary.failed;
    summary.skipped += report.summary.skipped;
  }
  const scored = reports.filter((report) => report.checks.some((check) => check.status !== "skip"));
  const averageScore =
    scored.length > 0
      ? Math.round(scored.reduce((sum, report) => sum + report.score.overall, 0) / scored.length)
      : null;
  return {
    schemaVersion: 1,
    engineVersion: ENGINE_VERSION,
    startUrl,
    crawledAt,
    settings,
    pageCount: pages.length,
    failedCount: failed.length,
    averageScore,
    grade: averageScore === null ? null : gradeFromScore(averageScore),
    confidence: combineConfidence(reports),
    categories: averageCategoryScores(reports),
    summary,
    pages: [...pages],
    failed: [...failed],
  };
}

/**
 * Crawls a site starting at `options.target`: the start page, sitemap.xml URLs
 * and same-origin links up to `maxPages`/`maxDepth`, auditing each fetched page
 * with the deterministic core engine. Individual page failures are collected
 * instead of aborting the whole crawl; only a complete failure throws.
 */
export async function crawlSite(options: CrawlCommandOptions, io: CrawlIo = {}): Promise<CrawlReport> {
  const now = io.now ?? Date.now;
  const started = now();
  const crawledAt = new Date(started).toISOString();
  let startUrl: URL;
  try {
    startUrl = new URL(options.target);
  } catch {
    throw new FetchError(`"${options.target}" is not a valid URL.`);
  }
  if (startUrl.protocol !== "http:" && startUrl.protocol !== "https:") {
    throw new FetchError("crawl requires an http:// or https:// start URL.");
  }
  const startNormalized = normalizePageUrl(startUrl.href)!;
  const startHost = startUrl.hostname.toLowerCase();
  const visited = new Set<string>([startNormalized]);
  const queue: Array<{ url: string; depth: number }> = [{ url: startNormalized, depth: 0 }];

  const pages: CrawlPage[] = [];
  const failed: CrawlFailedPage[] = [];
  let sitemapLoaded = false;
  let cursor = 0;
  while (cursor < queue.length && pages.length < options.maxPages) {
    const item = queue[cursor]!;
    cursor += 1;
    const pageStarted = now();
    let fetched: FetchedPage;
    try {
      fetched = await fetchPage(item.url, options, io);
    } catch (error) {
      failed.push({
        url: redactUrl(item.url) ?? item.url,
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    let report: AuditReport;
    try {
      report = auditHtml(fetched.html, {
        url: fetched.finalUrl,
        mode: "live",
        httpHeaders: fetched.headers,
        now: pageStarted,
      });
      report = {
        ...report,
        url: redactUrl(report.url),
        durationMs: Math.max(0, now() - pageStarted),
      };
    } catch (error) {
      failed.push({
        url: redactUrl(item.url) ?? item.url,
        error: `Audit failed: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }
    pages.push({ url: item.url, finalUrl: fetched.finalUrl, status: fetched.status, report });

    if (!sitemapLoaded) {
      sitemapLoaded = true;
      const remaining = Math.max(0, options.maxPages - pages.length);
      const sitemapUrls = await loadSitemapUrls(startUrl, options, io, remaining);
      for (const url of sitemapUrls) {
        if (visited.has(url)) continue;
        visited.add(url);
        queue.push({ url, depth: 1 });
      }
    }

    if (item.depth >= options.maxDepth) continue;
    let discovered: Array<{ href: string; internal: boolean }> = [];
    try {
      const snapshot = snapshotFromHtml(fetched.html, { url: fetched.finalUrl, httpHeaders: fetched.headers });
      discovered = snapshot.links;
    } catch {
      discovered = [];
    }
    for (const link of discovered) {
      if (!isCrawlablePage(link.href, startHost)) continue;
      const normalized = normalizePageUrl(link.href);
      if (!normalized || visited.has(normalized)) continue;
      visited.add(normalized);
      queue.push({ url: normalized, depth: item.depth + 1 });
    }
  }

  if (pages.length === 0) {
    const firstError = failed[0]?.error ?? "No pages could be fetched.";
    throw new FetchError(`Crawl failed: ${firstError}`);
  }
  const report = aggregateCrawl(
    pages,
    failed,
    redactUrl(options.target) ?? options.target,
    { maxPages: options.maxPages, maxDepth: options.maxDepth },
    crawledAt,
  );
  report.pages = pages;
  return report;
}

export interface CrawlGateResult {
  ok: boolean;
  reasons: string[];
}

const IMPACT_RANK = { low: 1, medium: 2, high: 3, critical: 4 } as const;

/** Applies the same CI gates as `audit` across all audited crawl pages. */
export function evaluateCrawlGates(
  report: CrawlReport,
  gates: { minScore: number | null; maxSkipRatio: number | null; failOn: AuditCheckResult["impact"] | null },
): CrawlGateResult {
  const reasons: string[] = [];
  if (gates.minScore !== null && (report.averageScore === null || report.averageScore < gates.minScore)) {
    reasons.push(
      report.averageScore === null
        ? `no crawl pages produced a score (--min-score ${gates.minScore})`
        : `average score ${report.averageScore} is below --min-score ${gates.minScore}`,
    );
  }
  if (gates.maxSkipRatio !== null) {
    const skippedRatio = 1 - report.confidence;
    if (skippedRatio > gates.maxSkipRatio + 1e-9) {
      reasons.push(
        `skipped check weight is ${Math.round(skippedRatio * 100)}%, above --max-skip-ratio ${Math.round(gates.maxSkipRatio * 100)}%`,
      );
    }
  }
  if (gates.failOn !== null) {
    const matching: string[] = [];
    for (const page of report.pages) {
      const failed = page.report.checks.filter(
        (check) => check.status === "fail" && IMPACT_RANK[check.impact] >= IMPACT_RANK[gates.failOn as keyof typeof IMPACT_RANK],
      );
      const label = page.report.url ?? page.url;
      for (const check of failed) matching.push(`${label}: ${check.title}`);
    }
    if (matching.length > 0) {
      reasons.push(
        `${matching.length} ${gates.failOn}-or-higher impact ${matching.length === 1 ? "check failed" : "checks failed"}: ${matching.slice(0, 5).join("; ")}${matching.length > 5 ? `; and ${matching.length - 5} more` : ""}`,
      );
    }
  }
  return { ok: reasons.length === 0, reasons };
}
