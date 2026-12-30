import type { AuditCheckResult, EvidenceItem, ImageInfo } from "../types";
import { formatBytes, formatMs, isShopifyHost, parseUrlSafe, safeAssetPath } from "../utils";
import {
  evaluated,
  SCORE_CRITICAL,
  SCORE_FAIL,
  SCORE_PASS,
  SCORE_WARN,
  skipped,
  thresholdScore,
  type CheckContext,
  type CheckMeta,
} from "./helpers";

const META = {
  lcp: { id: "perf.lcp", category: "performance", title: "Largest Contentful Paint", weight: 3, impact: "high" },
  cls: { id: "perf.cls", category: "performance", title: "Cumulative Layout Shift", weight: 2, impact: "high" },
  tbt: { id: "perf.tbt", category: "performance", title: "Total Blocking Time", weight: 2, impact: "high" },
  weight: { id: "perf.page-weight", category: "performance", title: "Page transfer weight", weight: 2, impact: "medium" },
  requests: { id: "perf.requests", category: "performance", title: "Request count", weight: 1, impact: "medium" },
  renderBlocking: {
    id: "perf.render-blocking",
    category: "performance",
    title: "Render-blocking resources",
    weight: 2,
    impact: "high",
  },
  imageDelivery: {
    id: "perf.image-delivery",
    category: "performance",
    title: "Hero image delivery",
    weight: 2,
    impact: "medium",
  },
  thirdParty: {
    id: "perf.third-party-budget",
    category: "performance",
    title: "Third-party script budget",
    weight: 2,
    impact: "medium",
  },
} as const satisfies Record<string, CheckMeta>;

function missingProbe(meta: CheckMeta, metric: string, hint: string): AuditCheckResult {
  return skipped(meta, `No runtime ${metric} measurement was provided. Snapshot-only audits skip field metrics instead of guessing.`, [
    { label: "Probe", value: "not provided" },
    { label: "Hint", value: hint },
  ]);
}

function checkLcp(context: CheckContext): AuditCheckResult {
  const lcp = context.probe?.lcpMs;
  if (lcp === undefined || !Number.isFinite(lcp)) {
    return missingProbe(META.lcp, "LCP", "Run the audit from the browser extension or pass a runtime probe.");
  }
  const score = thresholdScore(lcp, 2500, 4000);
  const evidence: EvidenceItem[] = [
    { label: "LCP", value: formatMs(lcp) },
    { label: "Good threshold", value: "≤ 2.5 s" },
  ];
  if (context.probe?.lcpElement?.tagName) {
    evidence.push({
      label: "LCP element",
      value: `${context.probe.lcpElement.tagName}${context.probe.lcpElement.src ? ` · ${safeAssetPath(context.probe.lcpElement.src)}` : ""}`,
    });
  }
  const summary =
    score === SCORE_PASS
      ? `Largest contentful paint is ${formatMs(lcp)}, inside the good range.`
      : score === SCORE_WARN
        ? `Largest contentful paint is ${formatMs(lcp)}; Google's good threshold is 2.5 s.`
        : `Largest contentful paint is ${formatMs(lcp)}, well above the 2.5 s good threshold.`;
  return evaluated(META.lcp, score, summary, "Preload the LCP image, compress and serve it in WebP/AVIF at the rendered size, and remove render-blocking assets above it.", evidence);
}

function checkCls(context: CheckContext): AuditCheckResult {
  const cls = context.probe?.cls;
  if (cls === undefined || !Number.isFinite(cls)) {
    return missingProbe(META.cls, "CLS", "Run the audit from the browser extension to observe layout shifts.");
  }
  const score = thresholdScore(cls, 0.1, 0.25);
  const summary =
    score === SCORE_PASS
      ? `Layout shift is low at ${cls.toFixed(3)}.`
      : score === SCORE_WARN
        ? `Layout shift is ${cls.toFixed(3)}; aim for 0.1 or lower.`
        : `Layout shift is ${cls.toFixed(3)}, which feels jumpy for shoppers.`;
  return evaluated(META.cls, score, summary, "Reserve width and height on images, embeds and banners, and avoid injecting announcement bars above existing content.", [
    { label: "CLS", value: cls.toFixed(3) },
    { label: "Good threshold", value: "≤ 0.10" },
  ]);
}

function checkTbt(context: CheckContext): AuditCheckResult {
  const tbt = context.probe?.tbtMs ?? context.probe?.longTaskMs;
  if (tbt === undefined || !Number.isFinite(tbt)) {
    return missingProbe(META.tbt, "long-task", "Run the audit from the browser extension to observe long tasks.");
  }
  const score = thresholdScore(tbt, 200, 600);
  const evidence: EvidenceItem[] = [
    { label: "Blocking time", value: formatMs(tbt) },
    { label: "Good threshold", value: "≤ 200 ms" },
  ];
  if (context.probe?.longTaskCount !== undefined) {
    evidence.push({ label: "Long tasks", value: String(context.probe.longTaskCount) });
  }
  const summary =
    score === SCORE_PASS
      ? `Main-thread blocking is ${formatMs(tbt)}.`
      : score === SCORE_WARN
        ? `Main-thread blocking is ${formatMs(tbt)}; scripts are delaying interactions.`
        : `Main-thread blocking is ${formatMs(tbt)}; the storefront will feel sluggish on mid-range phones.`;
  return evaluated(META.tbt, score, summary, "Defer non-critical app scripts, split long tasks, and load marketing tags through Shopify Customer Events or a tag manager.", evidence);
}

function checkPageWeight(context: CheckContext): AuditCheckResult {
  const resources = context.probe?.resources;
  if (!resources || !Number.isFinite(resources.transferSizeBytes) || resources.transferSizeBytes <= 0) {
    return missingProbe(META.weight, "transfer-size", "Run the audit from the browser extension to observe resource timings.");
  }
  const bytes = resources.transferSizeBytes;
  const score = thresholdScore(bytes, 1.5 * 1024 * 1024, 3 * 1024 * 1024);
  const summary =
    score === SCORE_PASS
      ? `Initial transfer weight is ${formatBytes(bytes)} across ${resources.count} requests.`
      : score === SCORE_WARN
        ? `Initial transfer weight is ${formatBytes(bytes)}; heavy themes and apps slow down mobile shoppers.`
        : `Initial transfer weight is ${formatBytes(bytes)}, more than 3 MB.`;
  return evaluated(META.weight, score, summary, "Compress and convert hero/product media, lazy-load below-the-fold assets, and remove unused app widgets.", [
    { label: "Transfer size", value: formatBytes(bytes) },
    { label: "Requests", value: String(resources.count) },
    { label: "Good threshold", value: "≤ 1.5 MB" },
  ]);
}

function checkRequests(context: CheckContext): AuditCheckResult {
  const resources = context.probe?.resources;
  if (!resources || !Number.isFinite(resources.count)) {
    return missingProbe(META.requests, "request-count", "Run the audit from the browser extension to observe resource timings.");
  }
  const count = resources.count;
  const score = thresholdScore(count, 50, 90);
  const summary =
    score === SCORE_PASS
      ? `${count} resource requests loaded during the audit window.`
      : score === SCORE_WARN
        ? `${count} requests is above the 50-request budget; each app adds scripts, styles and fonts.`
        : `${count} requests is well above the 90-request ceiling.`;
  return evaluated(META.requests, score, summary, "Remove unused apps, bundle small scripts, and audit apps that inject duplicate jQuery or icon libraries.", [
    { label: "Requests", value: String(count) },
    { label: "Target", value: "≤ 50" },
  ]);
}

function checkRenderBlocking(context: CheckContext): AuditCheckResult {
  const blockingScripts = context.snapshot.scripts.filter((script) => script.isBlocking);
  const blockingStyles = context.snapshot.stylesheets.filter((style) => style.isBlocking);
  const total = blockingScripts.length + blockingStyles.length;
  const score = total <= 2 ? SCORE_PASS : total <= 5 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [];
  for (const script of blockingScripts.slice(0, 4)) {
    evidence.push({ label: "Blocking script", value: safeAssetPath(script.src ?? "(inline)") });
  }
  for (const style of blockingStyles.slice(0, 4)) {
    evidence.push({ label: "Blocking stylesheet", value: safeAssetPath(style.href) });
  }
  if (evidence.length === 0) evidence.push({ label: "Head resources", value: "none blocking" });
  const summary =
    score === SCORE_PASS
      ? `${total} render-blocking resources in <head> (${blockingScripts.length} scripts, ${blockingStyles.length} stylesheets).`
      : score === SCORE_WARN
        ? `${total} render-blocking resources in <head> delay first paint.`
        : `${total} render-blocking resources in <head> strongly delay first paint.`;
  return evaluated(META.renderBlocking, score, summary, "Add defer or async to non-critical scripts, inline critical CSS, and load app widgets after the main content.", evidence);
}

function pickHeroImage(images: readonly ImageInfo[]): ImageInfo {
  let hero = images[0]!;
  let bestArea = (hero.width ?? 0) * (hero.height ?? 0);
  for (const image of images.slice(1)) {
    const area = (image.width ?? 0) * (image.height ?? 0);
    if (area > bestArea) {
      hero = image;
      bestArea = area;
    }
  }
  return hero;
}

function checkImageDelivery(context: CheckContext): AuditCheckResult {
  const contentImages = context.snapshot.images.filter((image) => !image.isPixel);
  if (contentImages.length === 0) {
    return skipped(META.imageDelivery, "No content images were found in the HTML, so hero image delivery could not be scored.", [
      { label: "Images", value: String(context.snapshot.images.length) },
    ]);
  }
  const hero = pickHeroImage(contentImages);
  const hasDimensions = hero.width !== null && hero.height !== null;
  const isEager = hero.loading !== "lazy";
  const modernPattern = /\.(?:webp|avif)(?:[?#]|$)|[?&](?:format|fm)=(?:webp|avif)|\bimage\/avif\b|\bimage\/webp\b/i;
  const isModern = modernPattern.test(hero.src) || modernPattern.test(hero.srcset ?? "");
  const signals = [hasDimensions, isEager, isModern];
  const passedSignals = signals.filter(Boolean).length;
  const score = passedSignals === 3 ? SCORE_PASS : passedSignals === 2 ? SCORE_WARN : passedSignals === 1 ? SCORE_FAIL : SCORE_CRITICAL;
  const missing: string[] = [];
  if (!hasDimensions) missing.push("explicit width/height");
  if (!isEager) missing.push("eager loading (hero is lazy-loaded)");
  if (!isModern) missing.push("WebP/AVIF format");
  const summary =
    passedSignals === 3
      ? "The hero image has explicit dimensions, loads eagerly and uses a modern format."
      : `The hero image is missing ${missing.join(", ")}.`;
  return evaluated(META.imageDelivery, score, summary, "Serve the hero image in WebP/AVIF with width and height attributes, eager loading and fetchpriority=\"high\".", [
    { label: "Hero image", value: safeAssetPath(hero.src) },
    { label: "Declared size", value: hasDimensions ? `${hero.width} × ${hero.height}` : "not declared" },
    { label: "Format signal", value: isModern ? "modern (WebP/AVIF)" : "legacy or unknown" },
    { label: "Loading", value: hero.loading ?? "eager (default)" },
  ]);
}

function checkThirdPartyBudget(context: CheckContext): AuditCheckResult {
  const thirdPartyScripts = context.snapshot.scripts.filter((script) => {
    if (!script.src || !script.isThirdParty) return false;
    if (script.isShopify) return false;
    const host = parseUrlSafe(script.src)?.hostname ?? null;
    return !isShopifyHost(host);
  });
  const uniqueHosts = [...new Set(thirdPartyScripts.map((script) => parseUrlSafe(script.src ?? "")?.hostname ?? "unknown"))];
  const count = thirdPartyScripts.length;
  const score = count <= 4 ? SCORE_PASS : count <= 8 ? SCORE_WARN : SCORE_FAIL;
  const appNames = context.snapshot.shopify.apps.map((app) => app.name);
  const evidence: EvidenceItem[] = [
    { label: "Third-party scripts", value: String(count) },
    { label: "Unique hosts", value: uniqueHosts.length > 0 ? uniqueHosts.slice(0, 6).join(", ") : "none" },
  ];
  if (appNames.length > 0) evidence.push({ label: "Detected apps", value: appNames.join(", ") });
  const summary =
    score === SCORE_PASS
      ? `${count} third-party scripts load outside Shopify's own CDN.`
      : score === SCORE_WARN
        ? `${count} third-party scripts add JavaScript beyond the 4-script budget.`
        : `${count} third-party scripts are loaded; each one competes for main-thread time.`;
  return evaluated(META.thirdParty, score, summary, "Remove or lazy-load unused apps, enable Shopify Web Pixels for marketing tags, and defer non-essential chat and review widgets.", evidence);
}

export function runPerformanceChecks(context: CheckContext): AuditCheckResult[] {
  return [
    checkLcp(context),
    checkCls(context),
    checkTbt(context),
    checkPageWeight(context),
    checkRequests(context),
    checkRenderBlocking(context),
    checkImageDelivery(context),
    checkThirdPartyBudget(context),
  ];
}

export type { EvidenceItem };
