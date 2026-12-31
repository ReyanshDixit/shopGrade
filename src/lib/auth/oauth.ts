/**
 * Sanitises a post-login redirect target. Only same-origin absolute paths are
 * allowed; protocol-relative and backslash tricks fall back to the default.
 */
export function sanitizeNextPath(next: unknown, fallback = "/"): string {
  if (typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) {
    return fallback;
  }
  if (next.length > 200) return fallback;
  return next;
}
