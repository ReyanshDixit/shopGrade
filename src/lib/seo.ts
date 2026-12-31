/** Canonical origin for metadata, JSON-LD, sitemap and robots. */
export function siteUrl(): string {
  try {
    return new URL(process.env.APP_URL || "http://localhost:3000").origin;
  } catch {
    return "http://localhost:3000";
  }
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return new URL(path.startsWith("/") ? path : `/${path}`, `${siteUrl()}/`).toString();
}

/** Serializes JSON-LD safely for inline <script> injection. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
