import type { AuditCheckResult, EvidenceItem } from "../types";
import { safeAssetPath, truncate } from "../utils";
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
  lang: { id: "a11y.document-lang", category: "accessibility", title: "Page language for assistive tech", weight: 1, impact: "medium" },
  imageAlt: { id: "a11y.image-alt", category: "accessibility", title: "Meaningful image alt text", weight: 2, impact: "medium" },
  formLabels: { id: "a11y.form-labels", category: "accessibility", title: "Form control labels", weight: 3, impact: "high" },
  headingOrder: { id: "a11y.heading-order", category: "accessibility", title: "Heading hierarchy", weight: 2, impact: "medium" },
  landmarks: { id: "a11y.landmarks", category: "accessibility", title: "Landmarks & skip link", weight: 2, impact: "medium" },
  focusAria: { id: "a11y.focus-aria", category: "accessibility", title: "Focus & ARIA basics", weight: 2, impact: "high" },
  viewportZoom: { id: "a11y.viewport-zoom", category: "accessibility", title: "Pinch zoom not blocked", weight: 1, impact: "medium" },
} as const satisfies Record<string, CheckMeta>;

const SUSPICIOUS_ALT =
  /\.(?:jpe?g|png|gif|webp|avif|svg)\b|^(?:img|dsc|pxl|screenshot|photo|image|picture|banner|untitled)[\s_-]*\d*$/i;

function checkDocumentLang(context: CheckContext): AuditCheckResult {
  const lang = context.snapshot.lang;
  const evidence: EvidenceItem[] = [{ label: "html lang", value: lang ?? "missing" }];
  if (!lang) {
    return evaluated(
      META.lang,
      SCORE_FAIL,
      "The <html> element has no lang attribute, so screen readers cannot pick the right pronunciation rules.",
      'Add <html lang="{{ request.locale.iso_code }}"> (for example lang="en") to the theme layout.',
      evidence,
    );
  }
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(lang)) {
    return evaluated(
      META.lang,
      SCORE_WARN,
      `The html lang value "${truncate(lang, 40)}" is not a valid language tag.`,
      "Use a BCP 47 language tag such as en, en-US or de-DE.",
      evidence,
    );
  }
  return evaluated(META.lang, SCORE_PASS, `Document language is declared as "${lang}" for assistive technology.`, null, evidence);
}

function checkImageAlt(context: CheckContext): AuditCheckResult {
  const snapshot = context.snapshot;
  const contentImages = snapshot.images.filter((image) => !image.isPixel);
  if (contentImages.length === 0) {
    return skipped(META.imageAlt, "No content images were found, so alt text quality could not be scored.", [
      { label: "Content images", value: "0" },
    ]);
  }
  const missing = contentImages.filter((image) => image.alt === null);
  const decorative = contentImages.filter((image) => image.alt === "").length;
  const suspicious = contentImages.filter((image) => image.alt !== null && image.alt !== "" && SUSPICIOUS_ALT.test(image.alt.trim()));
  const violations = missing.length + suspicious.length;
  const ratio = violations / contentImages.length;
  const score = violations === 0 ? SCORE_PASS : ratio <= 0.2 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "Content images", value: String(contentImages.length) },
    { label: "Missing alt attribute", value: String(missing.length) },
    { label: "Decorative (alt=\"\")", value: String(decorative) },
    { label: "Filename-like alt", value: String(suspicious.length) },
  ];
  for (const image of missing.slice(0, 3)) {
    evidence.push({ label: "Missing alt", value: safeAssetPath(image.src) });
  }
  for (const image of suspicious.slice(0, 3)) {
    evidence.push({ label: "Weak alt", value: `${truncate(image.alt ?? "", 50)} (${safeAssetPath(image.src)})` });
  }
  const summary =
    score === SCORE_PASS
      ? `${contentImages.length} content image(s) have alt text, and ${decorative} are explicitly marked decorative.`
      : `${violations} of ${contentImages.length} content images need better alt text (${missing.length} missing, ${suspicious.length} filename-like).`;
  return evaluated(
    META.imageAlt,
    score,
    summary,
    'Describe what each product or editorial image shows. Use alt="" only for decorative images and avoid filenames such as "IMG_1234.jpg".',
    evidence,
  );
}

function checkFormLabels(context: CheckContext): AuditCheckResult {
  const controls = context.snapshot.accessibility.formControls;
  if (controls.length === 0) {
    return skipped(META.formLabels, "No form controls were found on the page, so field labels could not be scored.", [
      { label: "Form controls", value: "0" },
    ]);
  }
  const unlabeled = controls.filter((control) => !control.hasLabel);
  const labelled = controls.length - unlabeled.length;
  const ratio = labelled / controls.length;
  const score = unlabeled.length === 0 ? SCORE_PASS : ratio >= 0.75 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "Form controls", value: String(controls.length) },
    { label: "With accessible name", value: String(labelled) },
    { label: "Unlabeled", value: String(unlabeled.length) },
  ];
  for (const control of unlabeled.slice(0, 4)) {
    evidence.push({ label: "Missing label", value: control.type ? `${control.tag}[type=${control.type}]` : control.tag });
  }
  const summary =
    score === SCORE_PASS
      ? `All ${controls.length} form control(s) have an associated label or accessible name.`
      : `${unlabeled.length} of ${controls.length} form controls have no label, aria-label or aria-labelledby.`;
  return evaluated(
    META.formLabels,
    score,
    summary,
    "Associate every input, select and textarea with a visible <label for> (or wrap it in a label). Use aria-label for icon-only controls such as search and quantity buttons.",
    evidence,
  );
}

function checkHeadingOrder(context: CheckContext): AuditCheckResult {
  const headings = context.snapshot.accessibility.headings;
  if (headings.length === 0) {
    return skipped(META.headingOrder, "No H1-H6 headings were found, so heading order could not be scored.", [
      { label: "Headings", value: "0" },
    ]);
  }
  const violations: string[] = [];
  for (let index = 1; index < headings.length; index += 1) {
    const previous = headings[index - 1]!;
    const current = headings[index]!;
    if (current.level > previous.level + 1) {
      violations.push(`H${previous.level} → H${current.level}: ${truncate(current.text || "(empty heading)", 60)}`);
    }
  }
  const score = violations.length === 0 ? SCORE_PASS : violations.length <= 2 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "Headings", value: String(headings.length) },
    { label: "Level sequence", value: headings.slice(0, 12).map((heading) => `H${heading.level}`).join(" → ") },
    ...violations.slice(0, 4).map((violation) => ({ label: "Skipped level", value: violation })),
  ];
  const summary =
    violations.length === 0
      ? `Heading levels step down cleanly across ${headings.length} heading(s).`
      : `${violations.length} heading level jump(s) skip a level (for example H2 straight to H4).`;
  return evaluated(
    META.headingOrder,
    score,
    summary,
    "Use heading levels for document structure, not visual size: step H1 → H2 → H3 in order and restyle with CSS when needed.",
    evidence,
  );
}

function checkLandmarks(context: CheckContext): AuditCheckResult {
  const { hasMainLandmark, hasSkipLink } = context.snapshot.accessibility;
  const score = hasMainLandmark && hasSkipLink ? SCORE_PASS : hasMainLandmark || hasSkipLink ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "<main> landmark", value: hasMainLandmark ? "present" : "missing" },
    { label: "Skip link", value: hasSkipLink ? "present" : "missing" },
  ];
  if (score === SCORE_PASS) {
    return evaluated(META.landmarks, SCORE_PASS, "A main landmark and a skip-to-content link are present for keyboard and screen reader users.", null, evidence);
  }
  const missing: string[] = [];
  if (!hasMainLandmark) missing.push("<main> landmark");
  if (!hasSkipLink) missing.push("skip-to-content link");
  return evaluated(
    META.landmarks,
    score,
    `Page structure is missing ${missing.join(" and ")}.`,
    'Wrap the primary content in <main> and add a visually-hidden-until-focused <a class="skip-link" href="#MainContent">Skip to content</a> as the first focusable element.',
    evidence,
  );
}

function checkFocusAria(context: CheckContext): AuditCheckResult {
  const { positiveTabindexCount, ariaHiddenFocusableCount, unnamedControls } = context.snapshot.accessibility;
  const violations = positiveTabindexCount + ariaHiddenFocusableCount + unnamedControls.length;
  const score = violations === 0 ? SCORE_PASS : violations <= 2 ? SCORE_WARN : SCORE_FAIL;
  const evidence: EvidenceItem[] = [
    { label: "Positive tabindex", value: String(positiveTabindexCount) },
    { label: "Focusable inside aria-hidden", value: String(ariaHiddenFocusableCount) },
    { label: "Unnamed links/buttons", value: String(unnamedControls.length) },
  ];
  for (const control of unnamedControls.slice(0, 4)) {
    evidence.push({ label: "Missing accessible name", value: control.tag === "a" ? `link → ${control.description}` : control.description });
  }
  const summary =
    violations === 0
      ? "No positive tabindex, focusable aria-hidden content or unnamed links/buttons were found."
      : `${violations} keyboard/ARIA issue(s): ${positiveTabindexCount} positive tabindex, ${ariaHiddenFocusableCount} focusable inside aria-hidden, ${unnamedControls.length} unnamed control(s).`;
  return evaluated(
    META.focusAria,
    score,
    summary,
    "Remove positive tabindex values, never put focusable elements inside aria-hidden containers, and give icon-only links and buttons an aria-label.",
    evidence,
  );
}

function checkViewportZoom(context: CheckContext): AuditCheckResult {
  const viewport = context.snapshot.viewport;
  if (!viewport) {
    return skipped(META.viewportZoom, "No viewport meta tag was found, so pinch-zoom behavior could not be evaluated.", [
      { label: "Viewport", value: "missing" },
    ]);
  }
  const evidence: EvidenceItem[] = [{ label: "Viewport", value: truncate(viewport, 140) }];
  if (context.snapshot.accessibility.viewportBlocksZoom) {
    return evaluated(
      META.viewportZoom,
      SCORE_FAIL,
      "The viewport meta tag blocks pinch zoom (user-scalable=no or maximum-scale below 2).",
      'Use <meta name="viewport" content="width=device-width, initial-scale=1"> without user-scalable=no or maximum-scale=1.',
      evidence,
    );
  }
  return evaluated(META.viewportZoom, SCORE_PASS, "The viewport meta tag allows shoppers to pinch-zoom the page.", null, evidence);
}

export function runAccessibilityChecks(context: CheckContext): AuditCheckResult[] {
  return [
    checkDocumentLang(context),
    checkImageAlt(context),
    checkFormLabels(context),
    checkHeadingOrder(context),
    checkLandmarks(context),
    checkFocusAria(context),
    checkViewportZoom(context),
  ];
}
