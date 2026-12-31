import { parseDocument } from "htmlparser2";
import { findAll, findOne, getAttributeValue, getText } from "domutils";
import type { AnyNode, Element } from "domhandler";
import { detectShopify } from "./shopify";
import type {
  AccessibilityInfo,
  ContentInfo,
  FormControlInfo,
  HeadingInfo,
  ImageInfo,
  JsonLdSummary,
  LinkInfo,
  PlaceholderLinkInfo,
  ProductSchemaInfo,
  ScriptInfo,
  StoreSnapshot,
  StylesheetInfo,
  UnnamedControlInfo,
} from "./types";
import {
  collapseWhitespace,
  isShopifyHost,
  normalizeHost,
  parseUrlSafe,
  truncate,
  utf8ByteLength,
} from "./utils";

const BLOCKED_HEADERS = new Set([
  "cookie",
  "set-cookie",
  "authorization",
  "proxy-authorization",
  "x-forwarded-for",
  "x-real-ip",
  "referer",
  "forwarded",
]);

const SAFE_HEADER_PREFIXES = [
  "x-shopify-",
  "x-powered-by",
  "powered-by",
  "server",
  "x-cache",
  "content-type",
  "cache-control",
  "strict-transport-security",
  "content-security-policy",
  "x-content-type-options",
  "x-frame-options",
  "referrer-policy",
  "permissions-policy",
];

export function sanitizeHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headers) return result;
  for (const [rawKey, rawValue] of Object.entries(headers)) {
    const key = rawKey.toLowerCase();
    if (BLOCKED_HEADERS.has(key)) continue;
    if (!SAFE_HEADER_PREFIXES.some((prefix) => key === prefix || key.startsWith(prefix))) continue;
    result[key] = truncate(String(rawValue).replace(/[\r\n]+/g, " "), 200);
  }
  return result;
}

function isInHead(element: Element): boolean {
  let current: AnyNode | null = element.parent;
  while (current) {
    if (current.type === "tag" && (current as Element).name === "head") return true;
    current = current.parent;
  }
  return false;
}

function resolveHref(raw: string, baseUrl: string | null): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("//")) {
    try {
      return baseUrl ? new URL(trimmed, baseUrl).href : `https:${trimmed}`;
    } catch {
      return `https:${trimmed}`;
    }
  }
  if (baseUrl) {
    try {
      return new URL(trimmed, baseUrl).href;
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function parseDimension(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^\s*(\d+(?:\.\d+)?)/.exec(value);
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

function relTokens(value: string | undefined): string[] {
  return (value ?? "").toLowerCase().split(/\s+/).filter(Boolean);
}

const GENERIC_LINK_TEXTS = new Set([
  "click here",
  "here",
  "read more",
  "learn more",
  "more",
  "this link",
  "link",
  "details",
  "see more",
  "view more",
  "continue reading",
  "find out more",
]);

function normalizeLinkText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Text content including alt text from descendant images, used for accessible names. */
function textWithAlt(element: Element): string {
  const images = findAll((node) => node.name === "img", element.children);
  const altText = images.map((image) => getAttributeValue(image, "alt") ?? "").join(" ");
  return collapseWhitespace(`${getText(element)} ${altText}`);
}

function viewportBlocksZoom(viewport: string | null): boolean {
  if (!viewport) return false;
  for (const part of viewport.split(",")) {
    const [rawKey, rawValue] = part.split("=").map((segment) => segment.trim());
    if (!rawKey || rawValue === undefined) continue;
    const key = rawKey.toLowerCase();
    if (key === "user-scalable" && /^(?:no|0)$/i.test(rawValue)) return true;
    if (key === "maximum-scale") {
      const numeric = Number(rawValue);
      if (Number.isFinite(numeric) && numeric < 2) return true;
    }
  }
  return false;
}

function flattenJsonLd(node: unknown, types: Set<string>): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  if (Array.isArray(node)) {
    for (const item of node) nodes.push(...flattenJsonLd(item, types));
    return nodes;
  }
  if (!node || typeof node !== "object") return nodes;
  const record = node as Record<string, unknown>;
  const rawType = record["@type"];
  if (typeof rawType === "string") types.add(rawType);
  else if (Array.isArray(rawType)) {
    for (const item of rawType) if (typeof item === "string") types.add(item);
  }
  nodes.push(record);
  if (record["@graph"]) nodes.push(...flattenJsonLd(record["@graph"], types));
  return nodes;
}

function nonEmptyString(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function inspectProductSchema(nodes: Record<string, unknown>[]): ProductSchemaInfo | null {
  const products = nodes.filter((node) => {
    const type = node["@type"];
    if (typeof type === "string") return type === "Product";
    return Array.isArray(type) && type.includes("Product");
  });
  if (products.length === 0) return null;
  let hasName = false;
  let hasPrice = false;
  let hasAvailability = false;
  let hasBrand = false;
  for (const product of products) {
    if (nonEmptyString(product.name)) hasName = true;
    if (nonEmptyString(product.brand) || (typeof product.brand === "object" && product.brand !== null)) hasBrand = true;
    const offersRaw = product.offers;
    const offers = Array.isArray(offersRaw) ? offersRaw : offersRaw ? [offersRaw] : [];
    for (const offer of offers) {
      if (!offer || typeof offer !== "object") continue;
      const record = offer as Record<string, unknown>;
      const price = record.price ?? record.lowPrice ?? (record.priceSpecification as Record<string, unknown> | undefined)?.price;
      if (price !== undefined && price !== null && String(price).trim() !== "" && Number.isFinite(Number(price))) {
        hasPrice = true;
      }
      if (nonEmptyString(record.availability)) hasAvailability = true;
    }
  }
  return { present: true, valid: true, hasName, hasPrice, hasAvailability, hasBrand };
}

export interface SnapshotOptions {
  url?: string | null;
  httpHeaders?: Record<string, string>;
  fetchedAt?: string;
}

export function snapshotFromHtml(html: string, options: SnapshotOptions = {}): StoreSnapshot {
  const doc = parseDocument(html, {
    decodeEntities: true,
    lowerCaseAttributeNames: true,
    lowerCaseTags: true,
  });
  const pageUrl = parseUrlSafe(options.url ?? null);
  const baseUrl = pageUrl ? pageUrl.href : null;
  const siteHost = pageUrl ? pageUrl.hostname : null;
  const all = (name: string): Element[] => findAll((element) => element.name === name, doc.children);

  const htmlEl = findOne((element) => element.name === "html", doc.children);
  const base = {
    url: pageUrl ? `${pageUrl.protocol}//${pageUrl.host}${pageUrl.pathname}` : null,
    host: siteHost,
    protocol: pageUrl ? pageUrl.protocol.replace(":", "") : null,
    fetchedAt: options.fetchedAt ?? new Date().toISOString(),
    htmlBytes: utf8ByteLength(html),
  };

  const titleEl = findOne((element) => element.name === "title", doc.children);
  const titleText = titleEl ? collapseWhitespace(getText(titleEl)) : "";
  const title = titleText.length > 0 ? titleText : null;

  const metas = all("meta");
  const metaContent = (predicate: (element: Element) => boolean): string | null => {
    const found = metas.find(predicate);
    if (!found) return null;
    const content = getAttributeValue(found, "content");
    return content === undefined ? null : collapseWhitespace(content);
  };
  const nameIs = (element: Element, wanted: string): boolean =>
    (getAttributeValue(element, "name") ?? "").toLowerCase() === wanted;
  const propertyIs = (element: Element, wanted: string): boolean =>
    (getAttributeValue(element, "property") ?? "").toLowerCase() === wanted;

  const metaDescription = metaContent((element) => nameIs(element, "description"));
  const metaRobots = metaContent((element) => nameIs(element, "robots"));
  const viewport = metaContent((element) => nameIs(element, "viewport"));
  const og = {
    title: metaContent((element) => propertyIs(element, "og:title")),
    description: metaContent((element) => propertyIs(element, "og:description")),
    image: metaContent((element) => propertyIs(element, "og:image")),
    type: metaContent((element) => propertyIs(element, "og:type")),
    imageWidth: parseDimension(metaContent((element) => propertyIs(element, "og:image:width")) ?? undefined),
    imageHeight: parseDimension(metaContent((element) => propertyIs(element, "og:image:height")) ?? undefined),
    imageAlt: metaContent((element) => propertyIs(element, "og:image:alt")),
  };
  const twitterCard = metaContent((element) => nameIs(element, "twitter:card"));

  const linkEls = all("link");
  let canonical: string | null = null;
  let hasFavicon = false;
  const preconnects: string[] = [];
  const stylesheets: StylesheetInfo[] = [];
  for (const link of linkEls) {
    const rel = relTokens(getAttributeValue(link, "rel"));
    const hrefRaw = getAttributeValue(link, "href");
    if (rel.includes("canonical") && hrefRaw && canonical === null) {
      canonical = resolveHref(hrefRaw, baseUrl);
    }
    if (rel.includes("icon") || rel.includes("shortcut")) hasFavicon = true;
    if ((rel.includes("preconnect") || rel.includes("dns-prefetch")) && hrefRaw) {
      preconnects.push(resolveHref(hrefRaw, baseUrl));
    }
    if (rel.includes("stylesheet") && hrefRaw) {
      const href = resolveHref(hrefRaw, baseUrl);
      const host = parseUrlSafe(href)?.hostname ?? null;
      const media = (getAttributeValue(link, "media") ?? "").toLowerCase();
      const inHead = isInHead(link);
      const nonBlockingMedia = media === "print";
      stylesheets.push({
        href,
        inHead,
        isBlocking: inHead && !nonBlockingMedia,
        isThirdParty: siteHost !== null && host !== null && normalizeHost(host) !== normalizeHost(siteHost),
      });
    }
  }

  const images: ImageInfo[] = [];
  for (const image of all("img")) {
    const rawSrc =
      getAttributeValue(image, "src") ??
      getAttributeValue(image, "data-src") ??
      getAttributeValue(image, "data-original") ??
      "";
    const srcset = getAttributeValue(image, "srcset") ?? null;
    if (!rawSrc && !srcset) continue;
    const firstSrcset = srcset ? srcset.split(",")[0]?.trim().split(/\s+/)[0] ?? "" : "";
    const src = resolveHref(rawSrc || firstSrcset, baseUrl);
    const width = parseDimension(getAttributeValue(image, "width"));
    const height = parseDimension(getAttributeValue(image, "height"));
    const altRaw = getAttributeValue(image, "alt");
    const loadingRaw = getAttributeValue(image, "loading");
    const isPixel =
      (width !== null && height !== null && width <= 2 && height <= 2) ||
      /(?:^|[/_.-])(pixel|spacer|blank|transparent)\.(?:gif|png)|facebook\.com\/tr|google-analytics\.com\/collect|doubleclick\.net/i.test(
        src,
      );
    images.push({
      src,
      alt: altRaw === undefined ? null : collapseWhitespace(altRaw),
      width,
      height,
      loading: loadingRaw ? loadingRaw.toLowerCase() : null,
      srcset,
      isPixel,
    });
  }

  const idMap = new Map<string, Element>();
  for (const element of findAll(() => true, doc.children)) {
    const id = getAttributeValue(element, "id");
    if (id && !idMap.has(id)) idMap.set(id, element);
  }
  const ariaName = (element: Element): string => {
    const ariaLabel = collapseWhitespace(getAttributeValue(element, "aria-label") ?? "");
    if (ariaLabel) return ariaLabel;
    const labelledBy = getAttributeValue(element, "aria-labelledby");
    if (labelledBy) {
      const text = collapseWhitespace(
        labelledBy
          .split(/\s+/)
          .map((id) => {
            const target = idMap.get(id);
            return target ? textWithAlt(target) : "";
          })
          .join(" "),
      );
      if (text) return text;
    }
    return "";
  };

  const anchors = all("a");
  const links: LinkInfo[] = [];
  const placeholderLinks: PlaceholderLinkInfo[] = [];
  const genericLinks: PlaceholderLinkInfo[] = [];
  for (const anchor of anchors) {
    const hrefRaw = getAttributeValue(anchor, "href");
    if (hrefRaw === undefined) continue;
    const trimmed = hrefRaw.trim();
    const visibleLabel =
      textWithAlt(anchor) ||
      collapseWhitespace(getAttributeValue(anchor, "aria-label") ?? "") ||
      collapseWhitespace(getAttributeValue(anchor, "title") ?? "");
    if (trimmed === "" || trimmed === "#" || /^javascript:/i.test(trimmed)) {
      placeholderLinks.push({
        href: trimmed === "" ? "(empty)" : truncate(trimmed, 60),
        text: truncate(visibleLabel, 80),
      });
      continue;
    }
    if (trimmed.startsWith("#") || /^(javascript|mailto|tel|sms|data):/i.test(trimmed)) continue;
    const href = resolveHref(trimmed, baseUrl);
    const parsed = parseUrlSafe(href);
    if (parsed && parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    let internal = false;
    if (siteHost && parsed) internal = normalizeHost(parsed.hostname) === normalizeHost(siteHost);
    else if (!siteHost) internal = trimmed.startsWith("/") && !trimmed.startsWith("//");
    const targetRaw = getAttributeValue(anchor, "target");
    links.push({
      href,
      text: truncate(visibleLabel, 120),
      rel: getAttributeValue(anchor, "rel") ?? null,
      target: targetRaw ? targetRaw.trim().toLowerCase() || null : null,
      internal,
    });
    const normalized = normalizeLinkText(visibleLabel);
    if (normalized && GENERIC_LINK_TEXTS.has(normalized)) {
      genericLinks.push({ href: truncate(href, 100), text: truncate(visibleLabel, 80) });
    }
  }

  const labelForMap = new Map<string, string>();
  for (const label of all("label")) {
    const htmlFor = getAttributeValue(label, "for");
    if (!htmlFor) continue;
    const text = textWithAlt(label);
    if (!text) continue;
    const existing = labelForMap.get(htmlFor);
    labelForMap.set(htmlFor, existing ? `${existing} ${text}` : text);
  }
  const ancestorLabelText = (element: Element): string => {
    let current: AnyNode | null = element.parent;
    while (current) {
      if (current.type === "tag" && (current as Element).name === "label") return textWithAlt(current as Element);
      current = current.parent;
    }
    return "";
  };

  const formControls: FormControlInfo[] = [];
  const controlElements = findAll(
    (element) => element.name === "input" || element.name === "select" || element.name === "textarea",
    doc.children,
  );
  for (const control of controlElements) {
    const type = control.name === "input" ? (getAttributeValue(control, "type") ?? "text").toLowerCase() : null;
    if (type === "hidden") continue;
    if (getAttributeValue(control, "disabled") !== undefined) continue;
    const id = getAttributeValue(control, "id") ?? null;
    const name = getAttributeValue(control, "name") ?? null;
    let label = ariaName(control);
    if (!label && id) label = labelForMap.get(id) ?? "";
    if (!label) label = ancestorLabelText(control);
    if (!label) label = collapseWhitespace(getAttributeValue(control, "title") ?? "");
    if (!label && control.name === "input" && (type === "submit" || type === "button" || type === "reset")) {
      label = collapseWhitespace(getAttributeValue(control, "value") ?? "");
    }
    if (!label && control.name === "input" && type === "image") {
      label = collapseWhitespace(getAttributeValue(control, "alt") ?? "");
    }
    formControls.push({ tag: control.name, type, id, name, hasLabel: label.length > 0 });
  }

  const headingElements = findAll((element) => /^h[1-6]$/.test(element.name), doc.children);
  const headings: HeadingInfo[] = [];
  for (const heading of headingElements) {
    headings.push({ level: Number(heading.name.slice(1)), text: collapseWhitespace(getText(heading)) });
  }

  const hasMainLandmark = findAll(
    (element) =>
      element.name === "main" ||
      (getAttributeValue(element, "role") ?? "")
        .toLowerCase()
        .split(/\s+/)
        .includes("main"),
    doc.children,
  ).length > 0;

  const hasSkipLink = anchors.some((anchor) => {
    const href = (getAttributeValue(anchor, "href") ?? "").trim();
    if (!href.startsWith("#") || href.length < 2) return false;
    const text = textWithAlt(anchor);
    const signal = `${text} ${getAttributeValue(anchor, "class") ?? ""} ${getAttributeValue(anchor, "id") ?? ""}`;
    return /skip[-_\s]*(?:to[-_\s]*)?(?:main|content|navigation|nav)/i.test(signal) || /^skip\b/i.test(text);
  });

  let positiveTabindexCount = 0;
  for (const element of findAll(() => true, doc.children)) {
    const tabindex = getAttributeValue(element, "tabindex");
    if (tabindex === undefined) continue;
    const numeric = Number(tabindex.trim());
    if (Number.isFinite(numeric) && numeric > 0) positiveTabindexCount += 1;
  }

  const isFocusable = (element: Element): boolean => {
    const tag = element.name;
    if (tag === "a" && getAttributeValue(element, "href") !== undefined) return true;
    if (tag === "button" || tag === "select" || tag === "textarea") return true;
    if (tag === "input" && (getAttributeValue(element, "type") ?? "").toLowerCase() !== "hidden") return true;
    if ((getAttributeValue(element, "contenteditable") ?? "").toLowerCase() === "true") return true;
    const tabindex = getAttributeValue(element, "tabindex");
    if (tabindex !== undefined) {
      const numeric = Number(tabindex.trim());
      if (Number.isFinite(numeric) && numeric >= 0) return true;
    }
    return false;
  };
  const ariaHiddenFocusable = new Set<Element>();
  for (const hidden of findAll((element) => (getAttributeValue(element, "aria-hidden") ?? "").toLowerCase() === "true", doc.children)) {
    if (isFocusable(hidden)) ariaHiddenFocusable.add(hidden);
    for (const descendant of findAll(isFocusable, hidden.children)) ariaHiddenFocusable.add(descendant);
  }

  const unnamedControls: UnnamedControlInfo[] = [];
  for (const anchor of anchors) {
    const hrefRaw = getAttributeValue(anchor, "href");
    if (hrefRaw === undefined) continue;
    const trimmed = hrefRaw.trim();
    if (!trimmed || trimmed === "#" || /^javascript:/i.test(trimmed)) continue;
    const name = ariaName(anchor) || textWithAlt(anchor) || collapseWhitespace(getAttributeValue(anchor, "title") ?? "");
    if (!name) {
      unnamedControls.push({ tag: "a", description: truncate(resolveHref(trimmed, baseUrl), 100) });
    }
  }
  for (const button of all("button")) {
    const name = ariaName(button) || textWithAlt(button) || collapseWhitespace(getAttributeValue(button, "title") ?? "");
    if (!name) unnamedControls.push({ tag: "button", description: "button" });
  }

  const accessibility: AccessibilityInfo = {
    headings,
    formControls,
    hasMainLandmark,
    hasSkipLink,
    positiveTabindexCount,
    ariaHiddenFocusableCount: ariaHiddenFocusable.size,
    unnamedControls,
    viewportBlocksZoom: viewportBlocksZoom(viewport),
  };
  const content: ContentInfo = { placeholderLinks, genericLinks };

  const scripts: ScriptInfo[] = [];
  const inlineParts: string[] = [];
  let inlineScriptBytes = 0;
  for (const script of all("script")) {
    const srcRaw = getAttributeValue(script, "src");
    const type = (getAttributeValue(script, "type") ?? "").toLowerCase() || null;
    const async = getAttributeValue(script, "async") !== undefined;
    const defer = getAttributeValue(script, "defer") !== undefined;
    const inHead = isInHead(script);
    if (srcRaw) {
      const src = resolveHref(srcRaw, baseUrl);
      const host = parseUrlSafe(src)?.hostname ?? null;
      scripts.push({
        src,
        isThirdParty: siteHost !== null && host !== null && normalizeHost(host) !== normalizeHost(siteHost),
        isShopify: isShopifyHost(host),
        inHead,
        isBlocking: inHead && !async && !defer && type !== "module",
        async,
        defer,
        type,
        bytes: utf8ByteLength(src),
      });
    } else {
      const text = getText(script);
      inlineScriptBytes += utf8ByteLength(text);
      if (text.length > 0) inlineParts.push(text);
      scripts.push({
        src: null,
        isThirdParty: false,
        isShopify: false,
        inHead,
        isBlocking: false,
        async: false,
        defer: false,
        type,
        bytes: utf8ByteLength(text),
      });
    }
  }
  let inlineScriptText = inlineParts.join("\n");
  if (inlineScriptText.length > 400_000) inlineScriptText = inlineScriptText.slice(0, 400_000);

  const inlineStyleBlocks = all("style").length;

  const jsonLdTypes = new Set<string>();
  const jsonLdNodes: Record<string, unknown>[] = [];
  let validBlocks = 0;
  let invalidBlocks = 0;
  for (const script of all("script")) {
    if ((getAttributeValue(script, "type") ?? "").toLowerCase() !== "application/ld+json") continue;
    const text = getText(script).trim();
    if (!text) continue;
    try {
      const parsed: unknown = JSON.parse(text);
      validBlocks += 1;
      jsonLdNodes.push(...flattenJsonLd(parsed, jsonLdTypes));
    } catch {
      invalidBlocks += 1;
    }
  }
  const product = inspectProductSchema(jsonLdNodes);
  const jsonLd: JsonLdSummary = {
    types: [...jsonLdTypes].sort(),
    validBlocks,
    invalidBlocks,
    product,
  };

  const h1s = all("h1")
    .map((heading) => collapseWhitespace(getText(heading)))
    .filter((text) => text.length > 0);

  const shopifySections = findAll(
    (element) => {
      const id = getAttributeValue(element, "id") ?? "";
      const className = getAttributeValue(element, "class") ?? "";
      return id.startsWith("shopify-section") || className.split(/\s+/).includes("shopify-section");
    },
    doc.children,
  ).length;

  const shopifyCdnAssets = [
    ...images.map((image) => image.src),
    ...scripts.map((script) => script.src ?? ""),
    ...stylesheets.map((stylesheet) => stylesheet.href),
  ].filter((href) => /cdn\.shopify\.com|shopifycdn\.com|\/cdn\/shop\//i.test(href)).length;

  const trackingPixelCount = images.filter((image) => image.isPixel).length;
  const httpHeaders = sanitizeHeaders(options.httpHeaders);

  const shopify = detectShopify({
    url: base.url,
    html,
    inlineScriptText,
    scriptSrcs: scripts.map((script) => script.src ?? "").filter(Boolean),
    stylesheetHrefs: stylesheets.map((stylesheet) => stylesheet.href),
    imageSrcs: images.map((image) => image.src),
    linkHrefs: links.map((link) => link.href).concat(preconnects),
    preconnects,
    shopifySections,
    shopifyCdnAssets,
    trackingPixelCount,
    httpHeaders,
  });

  return {
    ...base,
    title,
    metaDescription,
    metaRobots,
    canonical,
    lang: htmlEl ? collapseWhitespace(getAttributeValue(htmlEl, "lang") ?? "") || null : null,
    viewport,
    h1s,
    images,
    links,
    scripts,
    inlineScriptBytes,
    inlineScriptText,
    stylesheets,
    inlineStyleBlocks,
    preconnects,
    jsonLd,
    og,
    twitterCard,
    hasFavicon,
    accessibility,
    content,
    shopify,
    httpHeaders,
  };
}
