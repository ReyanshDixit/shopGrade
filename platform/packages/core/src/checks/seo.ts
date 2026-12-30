import type { AuditCheckResult, EvidenceItem } from "../types";
import { safeAssetPath, truncate } from "../utils";
import {
  evaluated,
  SCORE_CRITICAL,
  SCORE_FAIL,
  SCORE_PASS,
  SCORE_WARN,
  skipped,
  type CheckContext,
  type CheckMeta,
} from "./helpers";

const META = {
  title: { id: "seo.title", category: "seo", title: "Page title", weight: 3, impact: "high" },
  description: { id: "seo.meta-description", category: "seo", title: "Meta description", weight: 3, impact: "high" },
  h1: { id: "seo.h1", category: "seo", title: "Single H1 heading", weight: 2, impact: "medium" },
  canonical: { id: "seo.canonical", category: "seo", title: "Canonical URL", weight: 1, impact: "medium" },
  indexability: { id: "seo.indexability", category: "seo", title: "Search indexability", weight: 2, impact: "high" },
  structuredData: { id: "seo.structured-data", category: "seo", title: "Structured data (JSON-LD)", weight: 2, impact: "medium" },
  social: { id: "seo.social-preview", category: "seo", title: "Social share preview", weight: 1, impact: "low" },
  altText: { id: "seo.image-alt", category: "seo", title: "Image alt coverage", weight: 2, impact: "medium" },
  internalLinks: { id: "seo.internal-links", category: "seo", title: "Internal crawl links", weight: 1, impact: "medium" },
  lang: { id: "seo.lang", category: "seo", title: "Document language", weight: 1, impact: "low" },
} as const satisfies Record<string, CheckMeta>;

function checkTitle(context: CheckContext): AuditCheckResult {
  const title = context.snapshot.title;
  if (!title) {
    return evaluated(META.title, SCORE_CRITICAL, "The page has no <title> element.", "Add a unique 30-60 character title that leads with the primary keyword and brand.", [
      { label: "Title", value: "missing" },
    ]);
  }
  const length = title.length;
  let score: number;
  if (length >= 30 && length <= 60) score = SCORE_PASS;
  else if ((length >= 15 && length < 30) || (length > 60 && length <= 70)) score = SCORE_WARN;
  else score = SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "Title", value: title },
    { label: "Length", value: `${length} characters (target 30-60)` },
  ];
  let summary: string;
  if (score === SCORE_PASS) summary = `Title length (${length}) is inside the 30-60 character sweet spot.`;
  else if (length < 30) summary = `Title is short at ${length} characters; search results have room for more context.`;
  else summary = `Title is ${length} characters and will be truncated in search results.`;
  return evaluated(META.title, score, summary, "Rewrite the title to 30-60 characters with the collection or product name first and the store name last.", evidence);
}

function checkDescription(context: CheckContext): AuditCheckResult {
  const description = context.snapshot.metaDescription;
  if (!description) {
    return evaluated(META.description, SCORE_CRITICAL, "The page has no meta description.", "Write a 70-160 character description with the key benefit and a reason to click.", [
      { label: "Meta description", value: "missing" },
    ]);
  }
  const length = description.length;
  let score: number;
  if (length >= 70 && length <= 160) score = SCORE_PASS;
  else if ((length >= 50 && length < 70) || (length > 160 && length <= 180)) score = SCORE_WARN;
  else score = SCORE_FAIL;
  let summary: string;
  if (score === SCORE_PASS) summary = `Meta description length (${length}) is inside the 70-160 character range.`;
  else if (length < 70) summary = `Meta description is short at ${length} characters.`;
  else summary = `Meta description is ${length} characters and will be cut off in search results.`;
  return evaluated(META.description, score, summary, "Aim for 70-160 characters that describe the assortment, offer and delivery promise without keyword stuffing.", [
    { label: "Meta description", value: truncate(description, 200) },
    { label: "Length", value: `${length} characters (target 70-160)` },
  ]);
}

function checkH1(context: CheckContext): AuditCheckResult {
  const h1s = context.snapshot.h1s;
  if (h1s.length === 0) {
    return evaluated(META.h1, SCORE_CRITICAL, "No non-empty H1 heading was found.", "Use one descriptive H1 that matches the page intent; keep secondary headings as H2/H3.", [
      { label: "H1 count", value: "0" },
    ]);
  }
  const evidence: EvidenceItem[] = [
    { label: "H1 count", value: String(h1s.length) },
    ...h1s.slice(0, 3).map((text, index) => ({ label: `H1 ${index + 1}`, value: truncate(text, 100) })),
  ];
  if (h1s.length > 1) {
    return evaluated(META.h1, SCORE_WARN, `Found ${h1s.length} H1 headings; competing H1s dilute the page's main topic.`, "Keep a single H1 for the page topic and demote section headings to H2.", evidence);
  }
  if (h1s[0]!.length < 8) {
    return evaluated(META.h1, SCORE_WARN, "The single H1 is very short and gives little context.", "Expand the H1 to describe the collection or product in natural language.", evidence);
  }
  return evaluated(META.h1, SCORE_PASS, "Exactly one descriptive H1 heading is present.", null, evidence);
}

function checkCanonical(context: CheckContext): AuditCheckResult {
  const canonical = context.snapshot.canonical;
  if (!canonical) {
    return evaluated(META.canonical, SCORE_WARN, "No canonical link was found in the HTML.", "Add a self-referencing <link rel=\"canonical\"> using the absolute storefront URL.", [
      { label: "Canonical", value: "missing" },
    ]);
  }
  const valid = /^https?:\/\//i.test(canonical);
  const evidence: EvidenceItem[] = [{ label: "Canonical", value: truncate(canonical, 140) }];
  if (!valid) {
    return evaluated(META.canonical, SCORE_WARN, "A canonical tag exists but does not resolve to an absolute URL.", "Use an absolute https URL in the canonical tag, including the correct collection or product handle.", evidence);
  }
  return evaluated(META.canonical, SCORE_PASS, "A canonical URL is present and absolute.", null, evidence);
}

function checkIndexability(context: CheckContext): AuditCheckResult {
  const robots = (context.snapshot.metaRobots ?? "").toLowerCase();
  const noindex = /\bnoindex\b/.test(robots) || /\bnone\b/.test(robots);
  const evidence: EvidenceItem[] = [{ label: "Meta robots", value: context.snapshot.metaRobots ?? "not set (indexable by default)" }];
  if (noindex) {
    return evaluated(META.indexability, SCORE_CRITICAL, "The page asks search engines not to index it (noindex).", "Remove noindex from meta robots on indexable storefront pages; keep it only for cart, account and search-result pages.", evidence);
  }
  return evaluated(META.indexability, SCORE_PASS, "No noindex directive blocks search engines from indexing this page.", null, evidence);
}

const RECOGNIZED_STRUCTURED_TYPES = [
  "organization",
  "onlinestore",
  "localbusiness",
  "website",
  "product",
  "productgroup",
  "breadcrumblist",
  "faqpage",
  "article",
  "itemlist",
  "collectionpage",
  "searchaction",
];

function checkStructuredData(context: CheckContext): AuditCheckResult {
  const { types, validBlocks, invalidBlocks } = context.snapshot.jsonLd;
  const evidence: EvidenceItem[] = [
    { label: "Valid JSON-LD blocks", value: String(validBlocks) },
    { label: "Invalid JSON-LD blocks", value: String(invalidBlocks) },
    { label: "Types", value: types.length > 0 ? types.join(", ") : "none" },
  ];
  if (validBlocks === 0 && invalidBlocks === 0) {
    return evaluated(META.structuredData, SCORE_FAIL, "No JSON-LD structured data was found.", "Add Organization/WebSite schema site-wide and Product or BreadcrumbList schema on the relevant templates.", evidence);
  }
  if (validBlocks === 0) {
    return evaluated(META.structuredData, SCORE_FAIL, `${invalidBlocks} JSON-LD block(s) are present but contain invalid JSON.`, "Fix the JSON syntax (often a Liquid quote or trailing comma) so rich results can be parsed.", evidence);
  }
  const recognized = types.some((type) => RECOGNIZED_STRUCTURED_TYPES.includes(type.toLowerCase()));
  if (invalidBlocks > 0) {
    return evaluated(META.structuredData, SCORE_WARN, `${validBlocks} valid JSON-LD block(s) found, but ${invalidBlocks} block(s) are invalid JSON.`, "Validate JSON-LD with the Rich Results Test and fix the malformed block.", evidence);
  }
  if (!recognized) {
    return evaluated(META.structuredData, SCORE_WARN, "Valid JSON-LD exists but does not use a recognized storefront type.", "Use Organization, WebSite, Product, BreadcrumbList or FAQPage schema so search engines can understand the page.", evidence);
  }
  return evaluated(META.structuredData, SCORE_PASS, `Valid JSON-LD structured data found (${types.slice(0, 4).join(", ")}).`, null, evidence);
}

function checkSocialPreview(context: CheckContext): AuditCheckResult {
  const { og, twitterCard } = context.snapshot;
  const hasText = Boolean(og.title || og.description);
  const hasImage = Boolean(og.image);
  const hasTwitter = Boolean(twitterCard);
  const signals = [hasText, hasImage, hasTwitter].filter(Boolean).length;
  const score = signals === 3 ? SCORE_PASS : signals === 2 ? SCORE_WARN : signals === 1 ? SCORE_FAIL : SCORE_CRITICAL;
  const evidence: EvidenceItem[] = [
    { label: "og:title", value: og.title ?? "missing" },
    { label: "og:image", value: og.image ? safeAssetPath(og.image) : "missing" },
    { label: "twitter:card", value: twitterCard ?? "missing" },
  ];
  if (signals === 3) return evaluated(META.social, SCORE_PASS, "Open Graph text, image and Twitter card metadata are present.", null, evidence);
  const missing: string[] = [];
  if (!hasText) missing.push("og:title/og:description");
  if (!hasImage) missing.push("og:image");
  if (!hasTwitter) missing.push("twitter:card");
  return evaluated(META.social, score, `Social share metadata is incomplete; missing ${missing.join(", ")}.`, "Add Open Graph tags (1200×630 image) and a twitter:card so shared links render a rich preview.", evidence);
}

function checkAltText(context: CheckContext): AuditCheckResult {
  const contentImages = context.snapshot.images.filter((image) => !image.isPixel);
  if (contentImages.length === 0) {
    return skipped(META.altText, "No content images were found, so alt coverage could not be scored.", [
      { label: "Content images", value: "0" },
    ]);
  }
  const withAlt = contentImages.filter((image) => image.alt !== null);
  const missing = contentImages.filter((image) => image.alt === null);
  const coverage = withAlt.length / contentImages.length;
  const score = coverage >= 0.9 ? SCORE_PASS : coverage >= 0.7 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "Alt coverage", value: `${Math.round(coverage * 100)}% (${withAlt.length}/${contentImages.length})` },
    ...missing.slice(0, 3).map((image) => ({ label: "Missing alt", value: safeAssetPath(image.src) })),
  ];
  const summary =
    score === SCORE_PASS
      ? `${Math.round(coverage * 100)}% of content images have an alt attribute.`
      : `${missing.length} of ${contentImages.length} content images are missing alt attributes.`;
  return evaluated(META.altText, score, summary, "Add descriptive alt text to product and editorial images; use alt=\"\" only for decorative images.", evidence);
}

function checkInternalLinks(context: CheckContext): AuditCheckResult {
  const internal = context.snapshot.links.filter((link) => link.internal);
  const score = internal.length >= 5 ? SCORE_PASS : internal.length >= 1 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "Internal links", value: String(internal.length) },
    ...internal.slice(0, 4).map((link) => ({ label: "Link", value: truncate(link.href, 100) })),
  ];
  const summary =
    score === SCORE_PASS
      ? `${internal.length} internal links give crawlers clear paths through the store.`
      : `Only ${internal.length} internal links were found in the HTML.`;
  return evaluated(META.internalLinks, score, summary, "Link navigation to key collections, products and policies with crawlable <a href> tags (not JavaScript-only menus).", evidence);
}

function checkLang(context: CheckContext): AuditCheckResult {
  const lang = context.snapshot.lang;
  const valid = Boolean(lang && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(lang));
  const evidence: EvidenceItem[] = [{ label: "html lang", value: lang ?? "missing" }];
  if (!valid) {
    return evaluated(META.lang, SCORE_FAIL, "The <html> element is missing a valid lang attribute.", "Set <html lang=\"{{ request.locale.iso_code }}\"> so search engines and screen readers know the page language.", evidence);
  }
  return evaluated(META.lang, SCORE_PASS, `Document language is declared as "${lang}".`, null, evidence);
}

export function runSeoChecks(context: CheckContext): AuditCheckResult[] {
  return [
    checkTitle(context),
    checkDescription(context),
    checkH1(context),
    checkCanonical(context),
    checkIndexability(context),
    checkStructuredData(context),
    checkSocialPreview(context),
    checkAltText(context),
    checkInternalLinks(context),
    checkLang(context),
  ];
}
