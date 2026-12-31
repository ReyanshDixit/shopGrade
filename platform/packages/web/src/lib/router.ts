export type Route =
  | { name: "landing"; query: URLSearchParams }
  | { name: "app"; query: URLSearchParams }
  | { name: "compare"; query: URLSearchParams }
  | { name: "report"; id: string; query: URLSearchParams }
  | { name: "privacy" }
  | { name: "terms" }
  | { name: "notFound"; path: string };

const PERSISTED_QUERY_KEYS = ["backend", "nosw"] as const;

function parsePathAndQuery(value: string): { pathname: string; params: URLSearchParams } {
  const queryIndex = value.indexOf("?");
  return {
    pathname: queryIndex === -1 ? value : value.slice(0, queryIndex),
    params: new URLSearchParams(queryIndex === -1 ? "" : value.slice(queryIndex + 1)),
  };
}

/**
 * Parses a clean History API location (`/report/aud_1?share=...`) as well as a
 * legacy hash location (`#/report/aud_1?share=...` or `/?backend=...#/app`).
 */
function parseLocationInput(input: string): { pathname: string; params: URLSearchParams } {
  let raw = input.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || raw.startsWith("//")) {
    try {
      const base = typeof window !== "undefined" ? window.location.origin : "http://localhost";
      const url = new URL(raw, base);
      raw = `${url.pathname}${url.search}${url.hash}`;
    } catch {
      // Fall back to treating the input as a path.
    }
  }

  const hashIndex = raw.indexOf("#");
  const main = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : raw.slice(hashIndex + 1);

  let pathname: string;
  let params: URLSearchParams;

  if (hash.startsWith("/")) {
    // Legacy hash route. Merge persistent params from the real query string,
    // letting route-specific hash params win when both are present.
    const hashParts = parsePathAndQuery(hash);
    pathname = hashParts.pathname;
    params = hashParts.params;
    const baseQueryIndex = main.indexOf("?");
    if (baseQueryIndex !== -1) {
      const baseParams = new URLSearchParams(main.slice(baseQueryIndex + 1));
      for (const [key, value] of baseParams) {
        if (!params.has(key)) params.append(key, value);
      }
    }
  } else {
    const base = parsePathAndQuery(main);
    pathname = base.pathname;
    params = base.params;
  }

  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  pathname = pathname.replace(/\/+$/, "") || "/";
  return { pathname, params };
}

export function parseRoute(location: string): Route {
  const { pathname, params } = parseLocationInput(location);

  if (pathname === "/") return { name: "landing", query: params };
  if (pathname === "/app") return { name: "app", query: params };
  if (pathname === "/compare") return { name: "compare", query: params };
  if (pathname === "/privacy") return { name: "privacy" };
  if (pathname === "/terms") return { name: "terms" };
  if (pathname.startsWith("/report/")) {
    const encodedId = pathname.slice("/report/".length);
    let id = encodedId;
    try {
      id = decodeURIComponent(encodedId);
    } catch {
      id = encodedId;
    }
    if (id) return { name: "report", id, query: params };
  }
  return { name: "notFound", path: pathname };
}

export function currentLocation(): string {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * Rewrites a legacy `#/path?query` URL to its clean History API equivalent and
 * returns true when a rewrite happened. Called on startup (and on hash changes)
 * so old bookmarks keep working.
 */
export function normalizeLegacyHashUrl(): boolean {
  if (typeof window === "undefined") return false;
  if (!window.location.hash.startsWith("#/")) return false;
  const { pathname, params } = parseLocationInput(
    `${window.location.pathname}${window.location.search}${window.location.hash}`,
  );
  const search = params.toString();
  window.history.replaceState(null, "", `${pathname}${search ? `?${search}` : ""}`);
  return true;
}

function withPersistentQuery(path: string): string {
  if (typeof window === "undefined") return path;
  const normalized = path.startsWith("#") ? path.slice(1) : path;
  const target = normalized.startsWith("/") ? normalized : `/${normalized}`;
  const hashIndex = target.indexOf("#");
  const base = hashIndex === -1 ? target : target.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : target.slice(hashIndex);
  const queryIndex = base.indexOf("?");
  const pathname = queryIndex === -1 ? base : base.slice(0, queryIndex);
  const params = new URLSearchParams(queryIndex === -1 ? "" : base.slice(queryIndex + 1));
  const current = new URLSearchParams(window.location.search);
  for (const key of PERSISTED_QUERY_KEYS) {
    if (!params.has(key) && current.has(key)) params.set(key, current.get(key) ?? "");
  }
  const search = params.toString();
  return `${pathname}${search ? `?${search}` : ""}${hash}`;
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (typeof window === "undefined") return;
  const target = withPersistentQuery(path);
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (options.replace) {
    if (target !== current) window.history.replaceState(null, "", target);
  } else if (target !== current) {
    window.history.pushState(null, "", target);
  }
  window.dispatchEvent(new Event("shopgrade:navigate"));
}

export function reportPath(id: string): string {
  return `/report/${encodeURIComponent(id)}`;
}

export function scrollToSection(id: string): void {
  const element = document.getElementById(id);
  if (element) element.scrollIntoView({ behavior: "smooth", block: "start" });
}
