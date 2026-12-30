import type { AuditCheckResult, EvidenceItem } from "../types";
import { redactUrl, safeAssetPath, truncate } from "../utils";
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
  https: { id: "trust.https", category: "trust", title: "HTTPS delivery", weight: 2, impact: "high" },
  mixedContent: { id: "trust.mixed-content", category: "trust", title: "Mixed content", weight: 2, impact: "high" },
  consent: { id: "trust.consent-signal", category: "trust", title: "Consent management signal", weight: 2, impact: "high" },
  trackers: { id: "trust.tracker-budget", category: "trust", title: "Advertising & analytics trackers", weight: 2, impact: "medium" },
  policies: { id: "trust.policy-links", category: "trust", title: "Privacy & terms links", weight: 1, impact: "medium" },
} as const satisfies Record<string, CheckMeta>;

function checkHttps(context: CheckContext): AuditCheckResult {
  const snapshot = context.snapshot;
  if (!snapshot.url || !snapshot.protocol) {
    return skipped(META.https, "No page URL was supplied, so HTTPS delivery could not be verified.", [
      { label: "URL", value: "not provided" },
    ]);
  }
  const evidence: EvidenceItem[] = [
    { label: "URL", value: redactUrl(snapshot.url) ?? snapshot.url },
    { label: "Protocol", value: snapshot.protocol.toUpperCase() },
  ];
  if (snapshot.protocol === "https") {
    return evaluated(META.https, SCORE_PASS, "The storefront is served over HTTPS.", null, evidence);
  }
  return evaluated(META.https, SCORE_CRITICAL, "The storefront is served over plain HTTP.", "Force HTTPS for every storefront URL and redirect http:// traffic with a 301 before launch.", evidence);
}

function checkMixedContent(context: CheckContext): AuditCheckResult {
  const snapshot = context.snapshot;
  if (!snapshot.url || snapshot.protocol !== "https") {
    return skipped(META.mixedContent, "Mixed content is skipped because the audited page is not confirmed HTTPS.", [
      { label: "Protocol", value: snapshot.protocol ?? "unknown" },
    ]);
  }
  const insecure = new Set<string>();
  const consider = (value: string) => {
    if (!/^http:\/\//i.test(value)) return;
    if (/^http:\/\/(?:www\.)?(?:w3\.org|schema\.org)\//i.test(value)) return;
    insecure.add(value);
  };
  for (const script of snapshot.scripts) if (script.src) consider(script.src);
  for (const style of snapshot.stylesheets) consider(style.href);
  for (const image of snapshot.images) consider(image.src);
  for (const preconnect of snapshot.preconnects) consider(preconnect);
  const count = insecure.size;
  const score = count === 0 ? SCORE_PASS : count <= 2 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [{ label: "Insecure subresources", value: String(count) }];
  for (const url of [...insecure].slice(0, 4)) {
    evidence.push({ label: "http:// resource", value: safeAssetPath(url) });
  }
  if (count === 0) {
    return evaluated(META.mixedContent, SCORE_PASS, "No insecure http:// subresources were found on the HTTPS page.", null, evidence);
  }
  return evaluated(META.mixedContent, score, `${count} resource(s) load over http:// on an HTTPS page and will be blocked as mixed content.`, "Serve every script, stylesheet and image from https:// or Shopify's CDN; check hard-coded app snippet URLs.", evidence);
}

function checkConsent(context: CheckContext): AuditCheckResult {
  const detection = context.snapshot.shopify;
  const signals = detection.consentSignals;
  const evidence: EvidenceItem[] = [
    { label: "Consent signals", value: signals.length > 0 ? signals.join(", ") : "none found" },
    { label: "Shopify Customer Privacy API", value: detection.customerPrivacyApi ? "present" : "not found" },
    { label: "Tracking pixels (1×1/known)", value: String(detection.trackingPixelCount) },
  ];
  if (signals.length === 0) {
    return evaluated(META.consent, SCORE_FAIL, "No consent management signal (Shopify Customer Privacy API or a CMP) was found in the page source.", "Enable Shopify's Customer Privacy API / privacy banner, or install a CMP (for example Pandectes, Cookiebot or OneTrust) and gate pixels behind consent.", evidence);
  }
  const summary = detection.customerPrivacyApi
    ? "Shopify Customer Privacy API signals are present for consent-aware tracking."
    : `A consent mechanism was detected (${signals.join(", ")}).`;
  return evaluated(META.consent, SCORE_PASS, summary, null, evidence);
}

function checkTrackers(context: CheckContext): AuditCheckResult {
  const detection = context.snapshot.shopify;
  const trackers = detection.trackers;
  const count = trackers.length;
  const score = count <= 2 ? SCORE_PASS : count <= 5 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "Trackers detected", value: count === 0 ? "none" : String(count) },
    { label: "Tracker names", value: count === 0 ? "none" : trackers.map((tracker) => tracker.name).join(", ") },
    { label: "Tracking pixels in HTML", value: String(detection.trackingPixelCount) },
  ];
  const summary =
    count === 0
      ? "No advertising or analytics trackers were detected in the page source."
      : score === SCORE_PASS
        ? `${count} tracker(s) detected (${trackers.map((tracker) => tracker.name).join(", ")}), within the privacy budget.`
        : score === SCORE_WARN
          ? `${count} trackers detected (${trackers.map((tracker) => tracker.name).join(", ")}); more than 2 is above the recommended budget.`
          : `${count} trackers detected (${trackers.map((tracker) => tracker.name).join(", ")}); the storefront loads a heavy ad-tech stack.`;
  return evaluated(META.trackers, score, summary, count > 2 ? "Remove trackers you do not actively use, load marketing tags only after consent, and prefer Shopify Web Pixels over duplicate hard-coded snippets." : null, evidence);
}

function checkPolicies(context: CheckContext): AuditCheckResult {
  const links = context.snapshot.links;
  const privacy = links.find((link) => /privacy|datenschutz|gizlilik|confidentialit/i.test(`${link.href} ${link.text}`));
  const terms = links.find((link) => /terms|conditions|tos\b|kullanım/i.test(`${link.href} ${link.text}`));
  const evidence: EvidenceItem[] = [
    { label: "Privacy policy link", value: privacy ? truncate(privacy.href, 110) : "not found" },
    { label: "Terms link", value: terms ? truncate(terms.href, 110) : "not found" },
  ];
  if (privacy && terms) {
    return evaluated(META.policies, SCORE_PASS, "Privacy policy and terms of service links are present in the page HTML.", null, evidence);
  }
  if (privacy || terms) {
    return evaluated(META.policies, SCORE_WARN, `Only the ${privacy ? "privacy policy" : "terms of service"} link was found in the HTML.`, "Link both privacy policy and terms of service from the footer on every template.", evidence);
  }
  return evaluated(META.policies, SCORE_FAIL, "Neither a privacy policy nor a terms of service link was found in the HTML.", "Add visible footer links to your privacy policy and terms of service; stores selling to EU/UK visitors should also link refund and cookie policies.", evidence);
}

export function runTrustChecks(context: CheckContext): AuditCheckResult[] {
  return [checkHttps(context), checkMixedContent(context), checkConsent(context), checkTrackers(context), checkPolicies(context)];
}
