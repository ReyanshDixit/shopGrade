export type Route =
  | { name: "landing"; query: URLSearchParams }
  | { name: "app"; query: URLSearchParams }
  | { name: "report"; id: string; query: URLSearchParams }
  | { name: "privacy" }
  | { name: "terms" }
  | { name: "notFound"; path: string };

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, "") || "/";
  const normalized = raw.startsWith("/") ? raw : `/${raw}`;
  const queryIndex = normalized.indexOf("?");
  const rawPath = queryIndex === -1 ? normalized : normalized.slice(0, queryIndex);
  const query = new URLSearchParams(queryIndex === -1 ? "" : normalized.slice(queryIndex + 1));
  const path = rawPath.replace(/\/+$/, "") || "/";

  if (path === "/") return { name: "landing", query };
  if (path === "/app") return { name: "app", query };
  if (path === "/privacy") return { name: "privacy" };
  if (path === "/terms") return { name: "terms" };
  if (path.startsWith("/report/")) {
    const encodedId = path.slice("/report/".length);
    let id = encodedId;
    try {
      id = decodeURIComponent(encodedId);
    } catch {
      id = encodedId;
    }
    if (id) return { name: "report", id, query };
  }
  return { name: "notFound", path };
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  const target = path.startsWith("#") ? path : `#${path.startsWith("/") ? path : `/${path}`}`;
  if (options.replace) {
    const url = `${window.location.pathname}${window.location.search}${target}`;
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    return;
  }
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    return;
  }
  window.location.hash = target;
}

export function reportPath(id: string): string {
  return `/report/${encodeURIComponent(id)}`;
}

export function scrollToSection(id: string): void {
  const element = document.getElementById(id);
  if (element) element.scrollIntoView({ behavior: "smooth", block: "start" });
}
