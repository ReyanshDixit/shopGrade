import { parseDocument } from "htmlparser2";
import { findAll, findOne, getAttributeValue, getText } from "domutils";
import type { AnyNode, Element } from "domhandler";
import { detectShopify } from "./shopify";
import type {
  ImageInfo,
  JsonLdSummary,
  LinkInfo,
  ProductSchemaInfo,
  ScriptInfo,
  StoreSnapshot,
  StylesheetInfo,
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

  const links: LinkInfo[] = [];
  for (const anchor of all("a")) {
    const hrefRaw = getAttributeValue(anchor, "href");
    if (!hrefRaw) continue;
    const trimmed = hrefRaw.trim();
    if (!trimmed || trimmed.startsWith("#") || /^(javascript|mailto|tel|sms|data):/i.test(trimmed)) continue;
    const href = resolveHref(trimmed, baseUrl);
    const parsed = parseUrlSafe(href);
    if (parsed && parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    let internal = false;
    if (siteHost && parsed) internal = normalizeHost(parsed.hostname) === normalizeHost(siteHost);
    else if (!siteHost) internal = trimmed.startsWith("/") && !trimmed.startsWith("//");
    const label =
      collapseWhitespace(getText(anchor)) ||
      collapseWhitespace(getAttributeValue(anchor, "aria-label") ?? "") ||
      collapseWhitespace(getAttributeValue(anchor, "title") ?? "");
    links.push({
      href,
      text: truncate(label, 120),
      rel: getAttributeValue(anchor, "rel") ?? null,
      internal,
    });
  }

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
    shopify,
    httpHeaders,
  };
}
