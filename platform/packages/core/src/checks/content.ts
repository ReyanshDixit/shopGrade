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
  linkTargets: { id: "content.link-targets", category: "content", title: "Link destinations", weight: 2, impact: "medium" },
  linkLabels: { id: "content.link-labels", category: "content", title: "Descriptive link text", weight: 2, impact: "low" },
  externalLinks: { id: "content.external-links", category: "content", title: "External & rel link hygiene", weight: 2, impact: "low" },
  schemaCoverage: { id: "content.schema-coverage", category: "content", title: "Structured data coverage", weight: 2, impact: "medium" },
  socialImage: { id: "content.social-image", category: "content", title: "Social share image quality", weight: 1, impact: "low" },
} as const satisfies Record<string, CheckMeta>;

function relHas(rel: string | null, tokens: readonly string[]): boolean {
  if (!rel) return false;
  const values = rel.toLowerCase().split(/\s+/).filter(Boolean);
  return tokens.some((token) => values.includes(token));
}

function checkLinkTargets(context: CheckContext): AuditCheckResult {
  const placeholders = context.snapshot.content.placeholderLinks;
  const score = placeholders.length === 0 ? SCORE_PASS : placeholders.length <= 2 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [{ label: "Placeholder links", value: String(placeholders.length) }];
  for (const link of placeholders.slice(0, 5)) {
    evidence.push({ label: link.href, value: link.text || "(no text)" });
  }
  if (placeholders.length === 0) {
    return evaluated(META.linkTargets, SCORE_PASS, "No placeholder, empty or javascript: link targets were found.", null, evidence);
  }
  return evaluated(
    META.linkTargets,
    score,
    `${placeholders.length} link(s) point to "#", an empty href or javascript: instead of a real destination.`,
    "Point every call to action at a real URL (collection, product, policy or contact page). Use <button> for actions that do not navigate.",
    evidence,
  );
}

function checkLinkLabels(context: CheckContext): AuditCheckResult {
  const links = context.snapshot.links;
  if (links.length === 0) {
    return skipped(META.linkLabels, "No crawlable links were found, so anchor text quality could not be scored.", [
      { label: "Links", value: "0" },
    ]);
  }
  const generic = context.snapshot.content.genericLinks;
  const ratio = generic.length / links.length;
  const score = generic.length === 0 ? SCORE_PASS : generic.length <= 2 || ratio <= 0.05 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "Links checked", value: String(links.length) },
    { label: "Generic anchor texts", value: String(generic.length) },
    ...generic.slice(0, 4).map((link) => ({ label: `"${link.text}"`, value: truncate(link.href, 90) })),
  ];
  if (generic.length === 0) {
    return evaluated(META.linkLabels, SCORE_PASS, "Anchor text across the page is specific and descriptive.", null, evidence);
  }
  return evaluated(
    META.linkLabels,
    score,
    `${generic.length} link(s) use generic anchor text such as "click here" or "read more".`,
    'Rewrite anchor text to describe the destination (for example "Shop winter coats" or "Read the returns policy") so shoppers and search engines know what is linked.',
    evidence,
  );
}

function checkExternalLinks(context: CheckContext): AuditCheckResult {
  const links = context.snapshot.links;
  if (links.length === 0) {
    return skipped(META.externalLinks, "No crawlable links were found, so link rel hygiene could not be scored.", [
      { label: "Links", value: "0" },
    ]);
  }
  const externalBlank = links.filter((link) => !link.internal && link.target === "_blank" && !relHas(link.rel, ["noopener", "noreferrer"]));
  const internalNofollow = links.filter((link) => link.internal && relHas(link.rel, ["nofollow", "sponsored", "ugc"]));
  const violations = externalBlank.length + internalNofollow.length;
  const score = violations === 0 ? SCORE_PASS : violations <= 2 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "External links opening a new tab", value: String(externalBlank.length) },
    { label: "Internal links with nofollow/sponsored/ugc", value: String(internalNofollow.length) },
  ];
  for (const link of externalBlank.slice(0, 3)) {
    evidence.push({ label: "Missing rel=noopener", value: safeAssetPath(link.href) });
  }
  for (const link of internalNofollow.slice(0, 3)) {
    evidence.push({ label: "Internal nofollow", value: safeAssetPath(link.href) });
  }
  if (violations === 0) {
    return evaluated(META.externalLinks, SCORE_PASS, "External links opening new tabs use rel=noopener/noreferrer and internal links are crawlable.", null, evidence);
  }
  const parts: string[] = [];
  if (externalBlank.length > 0) parts.push(`${externalBlank.length} external link(s) use target="_blank" without rel="noopener"`);
  if (internalNofollow.length > 0) parts.push(`${internalNofollow.length} internal link(s) are marked nofollow/sponsored/ugc`);
  return evaluated(
    META.externalLinks,
    score,
    `Link hygiene needs attention: ${parts.join("; ")}.`,
    'Add rel="noopener noreferrer" to external links that open in a new tab, and remove nofollow from internal collection, product and policy links.',
    evidence,
  );
}

function checkSchemaCoverage(context: CheckContext): AuditCheckResult {
  const { types, validBlocks, invalidBlocks, product } = context.snapshot.jsonLd;
  const typeSet = new Set(types.map((type) => type.toLowerCase()));
  const hasOrganization = ["organization", "onlinestore", "localbusiness"].some((type) => typeSet.has(type));
  const evidence: EvidenceItem[] = [
    { label: "Valid JSON-LD blocks", value: String(validBlocks) },
    { label: "Invalid JSON-LD blocks", value: String(invalidBlocks) },
    { label: "Types", value: types.length > 0 ? types.join(", ") : "none" },
    { label: "Organization / OnlineStore", value: hasOrganization ? "present" : "missing" },
    {
      label: "Product schema",
      value: product
        ? `name ${product.hasName ? "yes" : "no"}, price ${product.hasPrice ? "yes" : "no"}, availability ${product.hasAvailability ? "yes" : "no"}`
        : "not present",
    },
  ];
  if (validBlocks === 0 && invalidBlocks === 0) {
    return evaluated(
      META.schemaCoverage,
      SCORE_FAIL,
      "No JSON-LD structured data describes the store or its products.",
      "Add Organization or OnlineStore schema site-wide and Product schema (with offers, price and availability) on product pages.",
      evidence,
    );
  }
  if (validBlocks === 0) {
    return evaluated(
      META.schemaCoverage,
      SCORE_FAIL,
      `${invalidBlocks} JSON-LD block(s) are present but none parse as valid JSON.`,
      "Fix the JSON syntax (Liquid quotes, trailing commas) before adding more schema types.",
      evidence,
    );
  }
  const productIncomplete = product !== null && (!product.hasName || !product.hasPrice || !product.hasAvailability);
  if (invalidBlocks > 0) {
    return evaluated(
      META.schemaCoverage,
      hasOrganization && !productIncomplete ? SCORE_WARN : SCORE_FAIL,
      `${invalidBlocks} JSON-LD block(s) contain invalid JSON, so search engines cannot read that data.`,
      "Validate JSON-LD with the Rich Results Test and fix the malformed block.",
      evidence,
    );
  }
  if (!hasOrganization) {
    return evaluated(
      META.schemaCoverage,
      SCORE_WARN,
      "JSON-LD is valid, but no Organization, OnlineStore or LocalBusiness node identifies the business.",
      "Add Organization or OnlineStore schema with name, url and logo site-wide so search engines can connect pages to the brand.",
      evidence,
    );
  }
  if (productIncomplete) {
    return evaluated(
      META.schemaCoverage,
      SCORE_FAIL,
      "Product schema is present but incomplete: name, price or availability is missing.",
      "Complete Product offers with price, priceCurrency and availability so rich results and merchant listings can render.",
      evidence,
    );
  }
  if (product) {
    return evaluated(
      META.schemaCoverage,
      SCORE_PASS,
      "Valid JSON-LD covers the business identity and a complete Product offer (name, price and availability).",
      null,
      evidence,
    );
  }
  return evaluated(
    META.schemaCoverage,
    SCORE_PASS,
    `Valid JSON-LD identifies the business (${types.slice(0, 3).join(", ")}); add Product schema on product templates if you have not already.`,
    null,
    evidence,
  );
}

function checkSocialImage(context: CheckContext): AuditCheckResult {
  const { og } = context.snapshot;
  if (!og.image) {
    return evaluated(
      META.socialImage,
      SCORE_CRITICAL,
      "No og:image was found, so shared links render without a preview image.",
      "Add <meta property=\"og:image\" content=\"https://cdn...\"> with a 1200×630 image, plus og:image:width, og:image:height and og:image:alt.",
      [{ label: "og:image", value: "missing" }],
    );
  }
  const absolute = /^https?:\/\//i.test(og.image);
  const width = og.imageWidth;
  const height = og.imageHeight;
  const hasDimensions = width !== null && height !== null;
  const largeEnough = hasDimensions && width >= 600 && height >= 300;
  const hasAlt = Boolean(og.imageAlt && og.imageAlt.trim());
  const evidence: EvidenceItem[] = [
    { label: "og:image", value: safeAssetPath(og.image) },
    { label: "Absolute URL", value: absolute ? "yes" : "no" },
    { label: "Dimensions", value: hasDimensions ? `${width}×${height}` : "not declared" },
    { label: "og:image:alt", value: hasAlt ? truncate(og.imageAlt ?? "", 80) : "missing" },
  ];
  if (!absolute) {
    return evaluated(
      META.socialImage,
      SCORE_FAIL,
      "og:image is a relative URL; some social crawlers cannot resolve it.",
      "Use an absolute https:// URL (1200×630) for og:image and declare og:image:width, og:image:height and og:image:alt.",
      evidence,
    );
  }
  if (!hasDimensions) {
    return evaluated(
      META.socialImage,
      SCORE_WARN,
      "og:image is set but og:image:width and og:image:height are missing.",
      "Declare og:image:width and og:image:height (ideally 1200×630) so social platforms can render the preview without fetching the image first.",
      evidence,
    );
  }
  if (!largeEnough) {
    return evaluated(
      META.socialImage,
      SCORE_WARN,
      `og:image is ${width}×${height}, smaller than the recommended 1200×630 share card.`,
      "Use a 1200×630 (1.91:1) image for og:image so link previews are not cropped or pixelated.",
      evidence,
    );
  }
  if (!hasAlt) {
    return evaluated(
      META.socialImage,
      SCORE_WARN,
      `og:image is well sized (${width}×${height}) but og:image:alt is missing.`,
      "Add og:image:alt so the shared card is accessible and descriptive when the image cannot load.",
      evidence,
    );
  }
  return evaluated(
    META.socialImage,
    SCORE_PASS,
    `og:image is an absolute ${width}×${height} share image with alt text.`,
    null,
    evidence,
  );
}

export function runContentChecks(context: CheckContext): AuditCheckResult[] {
  return [
    checkLinkTargets(context),
    checkLinkLabels(context),
    checkExternalLinks(context),
    checkSchemaCoverage(context),
    checkSocialImage(context),
  ];
}
