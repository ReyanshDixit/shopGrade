import type {
  AppCategory,
  DetectedApp,
  DetectedTracker,
  ShopifyDetection,
  ShopifyTheme,
} from "./types";
import { isShopifyHost, normalizeHost, parseUrlSafe } from "./utils";

interface AppSignature {
  id: string;
  name: string;
  category: AppCategory;
  patterns: readonly string[];
}

export const APP_SIGNATURES: readonly AppSignature[] = [
  { id: "klaviyo", name: "Klaviyo", category: "marketing", patterns: ["klaviyo.com", "klaviyo.js"] },
  { id: "gorgias", name: "Gorgias", category: "support", patterns: ["gorgias.chat", "gorgias.com"] },
  { id: "yotpo", name: "Yotpo", category: "reviews", patterns: ["yotpo.com", "staticw2.yotpo.com", "yotpo.min.js"] },
  { id: "judge-me", name: "Judge.me", category: "reviews", patterns: ["judge.me", "judgeme"] },
  { id: "okendo", name: "Okendo", category: "reviews", patterns: ["okendo"] },
  { id: "loox", name: "Loox", category: "reviews", patterns: ["loox.io", "loox.app"] },
  { id: "stamped", name: "Stamped.io", category: "reviews", patterns: ["stamped.io"] },
  { id: "recharge", name: "Recharge", category: "payments", patterns: ["rechargepayments.com", "recharge-widget", "recharge.js"] },
  { id: "afterpay", name: "Afterpay / Clearpay", category: "payments", patterns: ["afterpay", "clearpay"] },
  { id: "klarna", name: "Klarna", category: "payments", patterns: ["klarna"] },
  { id: "attentive", name: "Attentive", category: "marketing", patterns: ["attentive.com", "attn.tv"] },
  { id: "postscript", name: "Postscript", category: "marketing", patterns: ["postscript.io"] },
  { id: "privy", name: "Privy", category: "marketing", patterns: ["privy.com"] },
  { id: "smile", name: "Smile.io", category: "marketing", patterns: ["smile.io"] },
  { id: "rebuy", name: "Rebuy", category: "other", patterns: ["rebuyengine.com", "rebuy.js"] },
  { id: "searchanise", name: "Searchanise", category: "other", patterns: ["searchanise"] },
  { id: "route", name: "Route", category: "logistics", patterns: ["routeapp.io"] },
  { id: "hotjar", name: "Hotjar", category: "analytics", patterns: ["hotjar.com", "hotjar-"] },
  { id: "clarity", name: "Microsoft Clarity", category: "analytics", patterns: ["clarity.ms"] },
];

interface TrackerSignature {
  id: string;
  name: string;
  patterns: readonly string[];
}

export const TRACKER_SIGNATURES: readonly TrackerSignature[] = [
  { id: "meta-pixel", name: "Meta Pixel", patterns: ["connect.facebook.net", "fbevents.js", "fbq("] },
  { id: "tiktok-pixel", name: "TikTok Pixel", patterns: ["analytics.tiktok.com", "ttq.load"] },
  { id: "google-analytics", name: "Google Analytics", patterns: ["googletagmanager.com/gtag/js", "google-analytics.com/analytics.js", "gtag("] },
  { id: "google-tag-manager", name: "Google Tag Manager", patterns: ["googletagmanager.com/gtm.js", "gtm.start"] },
  { id: "hotjar", name: "Hotjar", patterns: ["static.hotjar.com", "hotjar.com/c/hotjar-"] },
  { id: "clarity", name: "Microsoft Clarity", patterns: ["clarity.ms/tag", "clarity.ms/s"] },
  { id: "pinterest-tag", name: "Pinterest Tag", patterns: ["s.pinimg.com/ct", "pintrk("] },
  { id: "snapchat-pixel", name: "Snapchat Pixel", patterns: ["sc-static.net/scevent", "snaptr("] },
  { id: "linkedin-insight", name: "LinkedIn Insight", patterns: ["snap.licdn.com", "lintrk("] },
  { id: "reddit-pixel", name: "Reddit Pixel", patterns: ["redditstatic.com/ads", "rdt("] },
  { id: "klaviyo-onsite", name: "Klaviyo onsite", patterns: ["klaviyo.com/onsite", "klaviyo.js"] },
];

interface ConsentSignature {
  id: string;
  name: string;
  patterns: readonly string[];
  isShopifyApi?: boolean;
}

const CONSENT_SIGNATURES: readonly ConsentSignature[] = [
  {
    id: "shopify-customer-privacy",
    name: "Shopify Customer Privacy API",
    patterns: ["shopify.loadfeatures", "privacybanner", "customerprivacy", "consent-tracking-api", "trackingconsent", "customer_privacy"],
    isShopifyApi: true,
  },
  { id: "onetrust", name: "OneTrust", patterns: ["onetrust", "otsdkstub", "optanon"] },
  { id: "cookiebot", name: "Cookiebot", patterns: ["cookiebot", "cookieconsent"] },
  { id: "cookieyes", name: "CookieYes", patterns: ["cookieyes", "cky-consent"] },
  { id: "iubenda", name: "Iubenda", patterns: ["iubenda"] },
  { id: "termly", name: "Termly", patterns: ["termly"] },
  { id: "osano", name: "Osano", patterns: ["osano"] },
  { id: "usercentrics", name: "Usercentrics", patterns: ["usercentrics"] },
  { id: "pandectes", name: "Pandectes", patterns: ["pandectes"] },
  { id: "complianz", name: "Complianz", patterns: ["complianz"] },
  { id: "consentmanager", name: "Consentmanager", patterns: ["consentmanager"] },
];

export interface DetectionInput {
  url: string | null;
  html: string;
  inlineScriptText: string;
  scriptSrcs: readonly string[];
  stylesheetHrefs: readonly string[];
  imageSrcs: readonly string[];
  linkHrefs: readonly string[];
  preconnects: readonly string[];
  shopifySections: number;
  shopifyCdnAssets: number;
  trackingPixelCount: number;
  httpHeaders?: Record<string, string>;
}

function includesAny(haystack: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => haystack.includes(pattern));
}

function extractTheme(inlineScriptText: string): ShopifyTheme {
  const theme: ShopifyTheme = { name: null, id: null, role: null };
  const objectMatch = /Shopify\.theme\s*=\s*(\{[^{}]*\})/i.exec(inlineScriptText);
  if (objectMatch?.[1]) {
    try {
      const parsed = JSON.parse(objectMatch[1]) as Record<string, unknown>;
      if (typeof parsed.name === "string") theme.name = parsed.name;
      if (typeof parsed.id === "number" || typeof parsed.id === "string") theme.id = String(parsed.id);
      if (typeof parsed.role === "string") theme.role = parsed.role;
    } catch {
      const block = objectMatch[1];
      theme.name = /name\s*:\s*["']([^"']+)["']/i.exec(block)?.[1] ?? null;
      theme.id = /id\s*:\s*["']?(\d+)["']?/i.exec(block)?.[1] ?? null;
      theme.role = /role\s*:\s*["']([^"']+)["']/i.exec(block)?.[1] ?? null;
    }
  }
  if (!theme.name) {
    theme.name = /Shopify\.theme\.name\s*=\s*["']([^"']+)["']/i.exec(inlineScriptText)?.[1] ?? null;
  }
  if (!theme.id) {
    theme.id = /Shopify\.theme\.id\s*=\s*["']?(\d+)["']?/i.exec(inlineScriptText)?.[1] ?? null;
  }
  return theme;
}

export function detectShopify(input: DetectionInput): ShopifyDetection {
  const strong = new Set<string>();
  const weak = new Set<string>();
  const url = parseUrlSafe(input.url);
  const host = url?.hostname ?? null;
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.httpHeaders ?? {})) {
    headers[key.toLowerCase()] = value.toLowerCase();
  }

  if (host && host.toLowerCase().endsWith(".myshopify.com")) strong.add("myshopify-subdomain");

  const assetHaystack = [
    input.inlineScriptText,
    ...input.scriptSrcs,
    ...input.stylesheetHrefs,
    ...input.imageSrcs,
    ...input.linkHrefs,
  ]
    .join("\n")
    .toLowerCase();
  const haystack = [...assetHaystack.split("\n"), ...input.preconnects].join("\n").toLowerCase();

  if (input.shopifyCdnAssets > 0 || /cdn\.shopify\.com|\/cdn\/shop\//.test(assetHaystack)) {
    strong.add("shopify-cdn-assets");
  }
  if (/shopify\.theme\s*=/i.test(input.inlineScriptText)) strong.add("shopify-theme-global");
  if (
    /(?:window\.)?shopify\.(?:shop|routes|currency|locale|country|customerid|theme)\b/i.test(
      input.inlineScriptText,
    ) ||
    /shopify\.loadfeatures/i.test(input.inlineScriptText) ||
    /shopify\.designmode/i.test(input.inlineScriptText)
  ) {
    strong.add("shopify-js-global");
  }
  if (input.shopifySections > 0) strong.add("shopify-section-markup");
  if (input.scriptSrcs.some((src) => /shopifycloud\.com|shopify\.com\/s\/|sdks\.shopifycdn\.com/i.test(src))) {
    strong.add("shopify-platform-scripts");
  }
  const headerSignalNames = ["x-shopify-stage", "x-shopify-shop-id", "x-shopify-api-version", "x-shopify-cache"];
  for (const name of headerSignalNames) {
    if (headers[name]) strong.add(`header:${name}`);
  }
  if (headers["powered-by"]?.includes("shopify") || headers["x-powered-by"]?.includes("shopify")) {
    strong.add("header:powered-by-shopify");
  }
  if (/monorail-edge\.shopifysvc\.com|web-pixels@|shopify-boomerang/.test(haystack)) {
    strong.add("shopify-telemetry-runtime");
  }

  if (input.preconnects.some((href) => /cdn\.shopify\.com|monorail-edge\.shopifysvc\.com|shopifycdn\.com/i.test(href))) {
    weak.add("shopify-preconnect");
  }
  if (/myshopify\.com/i.test(haystack)) weak.add("myshopify-url-reference");
  if (/checkout\.shopify\.com|\/checkouts\//i.test(haystack)) weak.add("shopify-checkout-url");
  if (/shopify-checkout-api-token|shopify-digital-wallet|shopify-features/i.test(input.html)) {
    weak.add("shopify-meta-token");
  }
  if (/shopify-section|shopify-block/i.test(haystack)) weak.add("shopify-section-class");

  const strongSignals = [...strong];
  const weakSignals = [...weak];
  let confidence = Math.min(1, strongSignals.length * 0.55 + weakSignals.length * 0.12);
  if (host && host.toLowerCase().endsWith(".myshopify.com")) confidence = Math.max(confidence, 0.97);
  confidence = Math.round(confidence * 100) / 100;
  const detected = strongSignals.length > 0 || weakSignals.length >= 2;

  const apps: DetectedApp[] = [];
  for (const signature of APP_SIGNATURES) {
    if (includesAny(haystack, signature.patterns)) {
      apps.push({ id: signature.id, name: signature.name, category: signature.category });
    }
  }

  const trackers: DetectedTracker[] = [];
  for (const signature of TRACKER_SIGNATURES) {
    if (includesAny(haystack, signature.patterns)) {
      trackers.push({ id: signature.id, name: signature.name });
    }
  }

  const consentSignals: string[] = [];
  let customerPrivacyApi = false;
  for (const signature of CONSENT_SIGNATURES) {
    if (includesAny(haystack, signature.patterns)) {
      consentSignals.push(signature.name);
      if (signature.isShopifyApi) customerPrivacyApi = true;
    }
  }

  return {
    detected,
    confidence,
    strongSignals,
    weakSignals,
    theme: extractTheme(input.inlineScriptText),
    apps,
    trackers,
    consentSignals,
    shopifyCdnAssets: input.shopifyCdnAssets,
    shopifySections: input.shopifySections,
    customerPrivacyApi,
    trackingPixelCount: input.trackingPixelCount,
  };
}

export function normalizeShopifyHost(host: string): string {
  return normalizeHost(host);
}

export function isShopifyDomainHost(host: string): boolean {
  return isShopifyHost(host);
}
