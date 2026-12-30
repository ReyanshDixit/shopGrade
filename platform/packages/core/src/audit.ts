import { runAllChecks } from "./checks";
import { buildScoreSummary, countChecks } from "./scoring";
import { snapshotFromHtml } from "./snapshot";
import {
  ENGINE_VERSION,
  REPORT_SCHEMA_VERSION,
  type AuditInput,
  type AuditMetrics,
  type AuditMode,
  type AuditReport,
  type RuntimeProbe,
} from "./types";
import { fnv1a, formatBytes, formatMs, isShopifyHost, parseUrlSafe, redactUrl } from "./utils";

export interface AuditOptions {
  mode?: AuditMode;
  id?: string;
  now?: number;
  probe?: RuntimeProbe | null;
  httpHeaders?: Record<string, string>;
}

function countBillableThirdPartyScripts(input: AuditInput, html: string): number {
  const matches = html.match(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi) ?? [];
  let count = 0;
  for (const tag of matches) {
    const src = /src\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1] ?? "";
    const host = parseUrlSafe(src, input.url)?.hostname ?? null;
    if (!host) continue;
    if (isShopifyHost(host)) continue;
    try {
      const pageHost = input.url ? new URL(input.url).hostname : null;
      if (!pageHost || host.replace(/^www\./, "") !== pageHost.replace(/^www\./, "")) count += 1;
    } catch {
      count += 1;
    }
  }
  return count;
}

export function runAudit(input: AuditInput, options: AuditOptions = {}): AuditReport {
  const startedAt = options.now ?? Date.now();
  const mode: AuditMode = options.mode ?? input.mode ?? (input.probe ? "live" : "snapshot");
  const probe = options.probe ?? input.probe ?? null;
  const httpHeaders = options.httpHeaders ?? input.httpHeaders ?? {};
  const snapshot = snapshotFromHtml(input.html, {
    url: input.url,
    httpHeaders,
    fetchedAt: new Date(startedAt).toISOString(),
  });
  const checks = runAllChecks({ snapshot, probe });
  const score = buildScoreSummary(checks);
  const counts = countChecks(checks);
  const redactedUrl = redactUrl(snapshot.url ?? input.url);
  const contentImages = snapshot.images.filter((image) => !image.isPixel);
  const metrics: AuditMetrics = {
    lcpMs: probe?.lcpMs ?? null,
    cls: probe?.cls ?? null,
    tbtMs: probe?.tbtMs ?? probe?.longTaskMs ?? null,
    ttfbMs: probe?.navigation?.ttfbMs ?? null,
    htmlBytes: snapshot.htmlBytes,
    titleLength: snapshot.title?.length ?? 0,
    metaDescriptionLength: snapshot.metaDescription?.length ?? 0,
    h1Count: snapshot.h1s.length,
    imageCount: contentImages.length,
    imagesMissingAlt: contentImages.filter((image) => image.alt === null).length,
    scriptCount: snapshot.scripts.length,
    blockingScriptCount: snapshot.scripts.filter((script) => script.isBlocking).length,
    thirdPartyScriptCount: countBillableThirdPartyScripts({ ...input, url: snapshot.url }, input.html),
    stylesheetCount: snapshot.stylesheets.length,
    appCount: snapshot.shopify.apps.length,
    trackerCount: snapshot.shopify.trackers.length,
    productSchemaPresent: snapshot.jsonLd.product?.present ?? false,
    requestCount: probe?.resources?.count ?? null,
    transferBytes: probe?.resources?.transferSizeBytes ?? null,
  };
  const criticalFindings = checks
    .filter((check) => check.status === "fail" && (check.impact === "critical" || check.impact === "high"))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5)
    .map((check) => check.title);
  const id =
    options.id ??
    `aud_${fnv1a(`${redactedUrl ?? "html-snapshot"}|${startedAt}|${metrics.htmlBytes}`).toString(36)}`;
  const finishedAt = options.now ?? Date.now();
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    engineVersion: ENGINE_VERSION,
    id,
    url: redactedUrl,
    host: snapshot.host,
    mode,
    auditedAt: new Date(startedAt).toISOString(),
    durationMs: Math.max(0, finishedAt - startedAt),
    score,
    detection: snapshot.shopify,
    checks,
    metrics,
    summary: {
      ...counts,
      criticalFindings,
    },
  };
}

export function auditHtml(
  html: string,
  options: {
    url?: string | null;
    probe?: RuntimeProbe | null;
    mode?: AuditMode;
    httpHeaders?: Record<string, string>;
    id?: string;
    now?: number;
  } = {},
): AuditReport {
  return runAudit(
    {
      url: options.url ?? null,
      html,
      probe: options.probe ?? null,
      mode: options.mode ?? (options.probe ? "live" : "snapshot"),
      httpHeaders: options.httpHeaders,
    },
    { id: options.id, now: options.now, mode: options.mode },
  );
}

export function describeMetrics(report: AuditReport): string[] {
  const lines: string[] = [];
  if (report.metrics.lcpMs !== null) lines.push(`LCP ${formatMs(report.metrics.lcpMs)}`);
  if (report.metrics.cls !== null) lines.push(`CLS ${report.metrics.cls.toFixed(3)}`);
  if (report.metrics.tbtMs !== null) lines.push(`TBT ${formatMs(report.metrics.tbtMs)}`);
  if (report.metrics.transferBytes !== null) lines.push(`Weight ${formatBytes(report.metrics.transferBytes)}`);
  lines.push(`HTML ${formatBytes(report.metrics.htmlBytes)}`);
  return lines;
}
