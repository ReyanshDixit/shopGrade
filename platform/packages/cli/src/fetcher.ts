export interface FetchedPage {
  html: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
}

export class FetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FetchError";
  }
}

const MAX_HTML_BYTES = 5 * 1024 * 1024;

export interface FetchHtmlOptions {
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

function validateUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchError(`"${raw}" is not a valid URL.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FetchError("Only http:// and https:// URLs can be fetched. Use a local HTML file for saved pages.");
  }
  return url;
}

/**
 * Direct fetch used by the CLI. The CLI runs on the user's machine, so it can
 * reach private and staging storefronts the hosted proxy intentionally blocks.
 */
export async function fetchHtmlDirect(rawUrl: string, options: FetchHtmlOptions): Promise<FetchedPage> {
  const url = validateUrl(rawUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: {
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "user-agent": "ShopGradeCLI/1.0 (+https://github.com/shopgrade; storefront audit)",
        },
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new FetchError(`Request timed out after ${Math.round(options.timeoutMs / 1000)}s.`);
      }
      const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : "";
      throw new FetchError(`Could not reach ${url.host}: ${error instanceof Error ? error.message : String(error)}${cause}`);
    }
    if (!response.ok) {
      throw new FetchError(`${url.host} responded with HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}.`);
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType && !/html|xml|text\/plain/i.test(contentType)) {
      throw new FetchError(`${url.host} returned ${contentType.split(";")[0]} instead of HTML.`);
    }
    const declared = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > MAX_HTML_BYTES) {
      throw new FetchError(`HTML is larger than the ${MAX_HTML_BYTES / (1024 * 1024)} MB CLI limit.`);
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await response.arrayBuffer();
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new FetchError(`Request timed out after ${Math.round(options.timeoutMs / 1000)}s.`);
      }
      throw new FetchError(`The response from ${url.host} was interrupted.`);
    }
    if (buffer.byteLength > MAX_HTML_BYTES) {
      throw new FetchError(`HTML is larger than the ${MAX_HTML_BYTES / (1024 * 1024)} MB CLI limit.`);
    }
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      const normalized = key.toLowerCase();
      if (
        normalized === "content-type" ||
        normalized === "content-security-policy" ||
        normalized === "strict-transport-security" ||
        normalized === "x-frame-options" ||
        normalized === "x-content-type-options" ||
        normalized === "referrer-policy" ||
        normalized === "permissions-policy" ||
        normalized === "server" ||
        normalized === "cache-control" ||
        normalized === "content-encoding"
      ) {
        headers[normalized] = value;
      }
    });
    return {
      html: new TextDecoder("utf-8").decode(buffer),
      finalUrl: response.url || url.href,
      status: response.status,
      headers,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches through a self-hosted ShopGrade backend. Useful in CI when direct
 * egress is restricted or when you want server-side headers (CSP, HSTS) included.
 */
export async function fetchHtmlViaProxy(rawUrl: string, proxyBaseUrl: string, options: FetchHtmlOptions): Promise<FetchedPage> {
  validateUrl(rawUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(options.timeoutMs, 15_000));
  try {
    let response: Response;
    try {
      response = await fetchImpl(`${proxyBaseUrl.replace(/\/+$/, "")}/api/fetch-store`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ url: rawUrl }),
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new FetchError("The ShopGrade proxy request timed out.");
      }
      throw new FetchError(`Could not reach the ShopGrade proxy at ${proxyBaseUrl}: ${error instanceof Error ? error.message : String(error)}`);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new FetchError(`The ShopGrade proxy returned HTTP ${response.status} with a non-JSON body.`);
    }
    if (!response.ok) {
      const message =
        payload && typeof payload === "object" && "error" in payload
          ? String((payload as { error?: { message?: unknown } }).error?.message ?? `HTTP ${response.status}`)
          : `HTTP ${response.status}`;
      throw new FetchError(`Proxy fetch failed: ${message}`);
    }
    const data = payload as Partial<FetchedPage> & { url?: unknown };
    if (typeof data.html !== "string") throw new FetchError("The ShopGrade proxy response did not include HTML.");
    const finalUrl =
      typeof data.finalUrl === "string" ? data.finalUrl : typeof data.url === "string" ? data.url : rawUrl;
    return {
      html: data.html,
      finalUrl,
      status: typeof data.status === "number" ? data.status : 200,
      headers: data.headers && typeof data.headers === "object" ? data.headers : {},
    };
  } finally {
    clearTimeout(timer);
  }
}
