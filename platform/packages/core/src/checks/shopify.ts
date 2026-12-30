import type { AuditCheckResult, EvidenceItem } from "../types";
import { safeAssetPath } from "../utils";
import {
  evaluated,
  SCORE_FAIL,
  SCORE_PASS,
  SCORE_WARN,
  skipped,
  type CheckContext,
  type CheckMeta,
} from "./helpers";

const META = {
  platform: { id: "shopify.platform", category: "shopify", title: "Shopify platform detection", weight: 3, impact: "high" },
  theme: { id: "shopify.theme", category: "shopify", title: "Theme identifiable", weight: 1, impact: "low" },
  apps: { id: "shopify.app-budget", category: "shopify", title: "Installed app budget", weight: 2, impact: "medium" },
  preconnect: { id: "shopify.cdn-preconnect", category: "shopify", title: "Shopify CDN preconnect", weight: 1, impact: "low" },
  schema: { id: "shopify.store-schema", category: "shopify", title: "Store & product schema completeness", weight: 2, impact: "medium" },
} as const satisfies Record<string, CheckMeta>;

function checkPlatform(context: CheckContext): AuditCheckResult {
  const detection = context.snapshot.shopify;
  const evidence: EvidenceItem[] = [
    { label: "Confidence", value: `${Math.round(detection.confidence * 100)}%` },
    { label: "Strong signals", value: detection.strongSignals.length > 0 ? detection.strongSignals.join(", ") : "none" },
    { label: "Supporting signals", value: detection.weakSignals.length > 0 ? detection.weakSignals.join(", ") : "none" },
  ];
  if (!detection.detected) {
    return evaluated(META.platform, 0, "No reliable Shopify platform signals were found; this may be a non-Shopify or headless storefront.", "If this is a Shopify store, audit it from the live storefront so theme globals, CDN assets and headers are present. Shopify-specific checks stay skipped for non-Shopify pages.", evidence);
  }
  const strongEnough = detection.strongSignals.length > 0 || detection.confidence >= 0.5;
  const score = strongEnough ? SCORE_PASS : SCORE_WARN;
  const summary = strongEnough
    ? `Shopify storefront detected with ${detection.strongSignals.length} strong signal(s) at ${Math.round(detection.confidence * 100)}% confidence.`
    : "Shopify storefront detected from weak signals only; confirm this is not a different platform referencing Shopify assets.";
  return evaluated(META.platform, score, summary, strongEnough ? null : "Capture the live page with headers or from the extension for stronger platform evidence.", evidence);
}

function checkTheme(context: CheckContext): AuditCheckResult {
  const detection = context.snapshot.shopify;
  if (!detection.detected) {
    return skipped(META.theme, "Theme detection is skipped because no Shopify storefront was detected.");
  }
  const theme = detection.theme;
  const evidence: EvidenceItem[] = [
    { label: "Theme name", value: theme.name ?? "not found" },
    { label: "Theme ID", value: theme.id ?? "not found" },
    { label: "Theme role", value: theme.role ?? "not found" },
  ];
  if (!theme.name) {
    return evaluated(META.theme, SCORE_WARN, "Shopify is detected, but Shopify.theme did not expose a theme name (headless, custom, or delayed script).", "Load the audit in the extension so the live Shopify.theme global can be read after scripts execute.", evidence);
  }
  return evaluated(META.theme, SCORE_PASS, `Theme identified as "${theme.name}"${theme.role ? ` (${theme.role} theme)` : ""}.`, null, evidence);
}

function checkApps(context: CheckContext): AuditCheckResult {
  const detection = context.snapshot.shopify;
  if (!detection.detected) {
    return skipped(META.apps, "App budget is skipped because no Shopify storefront was detected.");
  }
  const count = detection.apps.length;
  const score = count <= 8 ? SCORE_PASS : count <= 14 ? SCORE_WARN : SCORE_FAIL;
  const byCategory = new Map<string, string[]>();
  for (const app of detection.apps) {
    const list = byCategory.get(app.category) ?? [];
    list.push(app.name);
    byCategory.set(app.category, list);
  }
  const evidence: EvidenceItem[] = [
    { label: "Apps detected", value: String(count) },
    { label: "Recommended ceiling", value: "≤ 8 apps" },
  ];
  for (const [category, names] of [...byCategory.entries()].slice(0, 5)) {
    evidence.push({ label: category, value: names.join(", ") });
  }
  const summary =
    count === 0
      ? "No known third-party Shopify apps were detected in the page source."
      : score === SCORE_PASS
        ? `${count} known app(s) detected, within the 8-app budget.`
        : score === SCORE_WARN
          ? `${count} known apps detected; app scripts are starting to add up.`
          : `${count} known apps detected, which usually means duplicated scripts and slower pages.`;
  return evaluated(META.apps, score, summary, count > 8 ? "Audit each app for overlap (reviews, popups, support, analytics), remove unused ones and defer the rest through Shopify Web Pixels." : null, evidence);
}

function checkPreconnect(context: CheckContext): AuditCheckResult {
  const detection = context.snapshot.shopify;
  if (!detection.detected) {
    return skipped(META.preconnect, "CDN preconnect is skipped because no Shopify storefront was detected.");
  }
  if (detection.shopifyCdnAssets === 0) {
    return skipped(META.preconnect, "No Shopify CDN assets were found in the parsed HTML.", [
      { label: "Shopify CDN assets", value: "0" },
    ]);
  }
  const preconnect = context.snapshot.preconnects.find((href) => /cdn\.shopify\.com|shopifycdn\.com/i.test(href));
  const evidence: EvidenceItem[] = [
    { label: "Shopify CDN assets", value: String(detection.shopifyCdnAssets) },
    { label: "cdn.shopify.com preconnect", value: preconnect ? safeAssetPath(preconnect) : "missing" },
  ];
  if (preconnect) {
    return evaluated(META.preconnect, SCORE_PASS, "The page preconnects to Shopify's CDN for product and theme media.", null, evidence);
  }
  return evaluated(META.preconnect, SCORE_WARN, "Shopify CDN assets are used, but no preconnect hint warms the connection.", "Add <link rel=\"preconnect\" href=\"https://cdn.shopify.com\" crossorigin> to the theme head.", evidence);
}

function checkStoreSchema(context: CheckContext): AuditCheckResult {
  const detection = context.snapshot.shopify;
  if (!detection.detected) {
    return skipped(META.schema, "Schema completeness is skipped because no Shopify storefront was detected.");
  }
  const { product, types } = context.snapshot.jsonLd;
  const evidence: EvidenceItem[] = [{ label: "JSON-LD types", value: types.length > 0 ? types.join(", ") : "none" }];
  if (product?.present) {
    const signals = [product.hasName, product.hasPrice, product.hasAvailability];
    const passed = signals.filter(Boolean).length;
    const score = passed === 3 ? SCORE_PASS : passed === 2 ? SCORE_WARN : SCORE_FAIL;
    evidence.push(
      { label: "Product schema", value: "present" },
      { label: "name", value: product.hasName ? "present" : "missing" },
      { label: "offers.price", value: product.hasPrice ? "present" : "missing" },
      { label: "offers.availability", value: product.hasAvailability ? "present" : "missing" },
      { label: "brand", value: product.hasBrand ? "present" : "optional" },
    );
    const summary =
      score === SCORE_PASS
        ? "Product structured data includes name, price and availability."
        : "Product structured data is incomplete; missing fields limit rich results.";
    return evaluated(META.schema, score, summary, score === SCORE_PASS ? null : "Output complete Product JSON-LD from Liquid: name, brand, offers.price, offers.priceCurrency and offers.availability.", evidence);
  }
  const storeLevel = types.find((type) => /^(Organization|OnlineStore|WebSite|LocalBusiness|Store)$/i.test(type));
  if (storeLevel) {
    evidence.push({ label: "Store schema", value: storeLevel });
    return evaluated(META.schema, SCORE_PASS, `No Product schema on this template (expected outside product pages), and ${storeLevel} schema is present.`, null, evidence);
  }
  return evaluated(META.schema, SCORE_FAIL, "Neither Product nor Organization/WebSite JSON-LD was found.", "Add Organization and WebSite schema to theme.liquid and complete Product schema on product templates.", evidence);
}

export function runShopifyChecks(context: CheckContext): AuditCheckResult[] {
  return [checkPlatform(context), checkTheme(context), checkApps(context), checkPreconnect(context), checkStoreSchema(context)];
}
