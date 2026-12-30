const SHOPIFY_HOST_SUFFIXES = [
  "shopify.com",
  "shopifycdn.com",
  "shopifycdn.net",
  "myshopify.com",
  "shopifycloud.com",
  "shopifysvc.com",
  "shopifyapps.com",
  "shopifypreview.com",
];

export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1))}…`;
}

export function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

export function parseUrlSafe(value: string | null | undefined, base?: string | null): URL | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("data:") || trimmed.startsWith("javascript:") || trimmed.startsWith("mailto:") || trimmed.startsWith("tel:")) {
    return null;
  }
  try {
    return base ? new URL(trimmed, base) : new URL(trimmed);
  } catch {
    return null;
  }
}

/**
 * Removes query strings and fragments before a URL is stored in a report.
 * Storefront URLs can contain emails, tokens or PII in query parameters.
 */
export function redactUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = parseUrlSafe(value);
  if (!parsed) {
    const withoutQuery = value.trim().split(/[?#]/, 1)[0] ?? value;
    if (/^[a-z][a-z0-9+.-]*:/i.test(withoutQuery) && !/^https?:/i.test(withoutQuery)) return null;
    return withoutQuery || null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
}

export function safeAssetPath(value: string): string {
  if (!value) return "(empty)";
  if (value.startsWith("data:")) return `data: asset (${value.length} chars)`;
  const parsed = parseUrlSafe(value);
  if (!parsed) return truncate(value.split(/[?#]/, 1)[0] ?? value, 120);
  return truncate(`${parsed.host}${parsed.pathname}`, 120);
}

export function isShopifyHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const normalized = host.toLowerCase();
  return SHOPIFY_HOST_SUFFIXES.some((suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`));
}

export function isThirdPartyUrl(url: string, siteHost: string | null): boolean {
  const parsed = parseUrlSafe(url);
  if (!parsed) return false;
  if (!siteHost) return false;
  return normalizeHost(parsed.hostname) !== normalizeHost(siteHost);
}

export function hostOf(url: string): string | null {
  const parsed = parseUrlSafe(url);
  return parsed ? parsed.hostname : null;
}

export function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 KB";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatMs(ms: number): string {
  if (!Number.isFinite(ms)) return "n/a";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}
