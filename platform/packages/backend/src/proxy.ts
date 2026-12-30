import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import type { LookupFunction } from "node:net";
import { sanitizeHeaders } from "@shopgrade/core";

export type LookupAddress = { address: string; family: number };
export type LookupFn = (hostname: string) => Promise<LookupAddress[]>;

export interface ProxyOptions {
  allowPrivate: boolean;
  timeoutMs: number;
  maxBytes: number;
  maxRedirects?: number;
  userAgent?: string;
  lookup?: LookupFn;
}

export interface StoreFetchResult {
  url: string;
  finalUrl: string;
  status: number;
  html: string;
  headers: Record<string, string>;
  bytes: number;
  elapsedMs: number;
  redirects: number;
}

export class ProxyError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "ProxyError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function isPrivateV4(a: number, b: number, c: number, d: number): boolean {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  if (d > 255 || c > 255 || b > 255) return true;
  return false;
}

function ipv6Groups(ip: string): number[] | null {
  let address = ip.toLowerCase();
  const zone = address.indexOf("%");
  if (zone >= 0) address = address.slice(0, zone);
  const v4Tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (v4Tail?.[1]) {
    const octets = v4Tail[1].split(".").map((part) => Number.parseInt(part, 10));
    if (octets.length !== 4 || octets.some((part) => !Number.isFinite(part) || part < 0 || part > 255)) return null;
    const high = ((octets[0]! << 8) | octets[1]!).toString(16);
    const low = ((octets[2]! << 8) | octets[3]!).toString(16);
    address = `${address.slice(0, -v4Tail[1].length)}${high}:${low}`;
  }
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  let parts: string[];
  if (halves.length === 2) {
    const fill = 8 - left.length - right.length;
    if (fill < 0) return null;
    parts = [...left, ...Array.from({ length: fill }, () => "0"), ...right];
  } else {
    parts = left;
  }
  if (parts.length !== 8) return null;
  const groups: number[] = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

/**
 * Returns true for loopback, private, link-local, CGNAT, multicast, documentation
 * and other non-public addresses. Used to stop the URL proxy from reaching
 * internal services, cloud metadata endpoints or the host machine itself.
 */
export function isPrivateAddress(ip: string): boolean {
  const trimmed = ip.trim().replace(/^\[|\]$/g, "");
  const version = net.isIP(trimmed);
  if (version === 4) {
    const octets = trimmed.split(".").map((part) => Number.parseInt(part, 10));
    if (octets.length !== 4 || octets.some((part) => !Number.isFinite(part))) return true;
    return isPrivateV4(octets[0]!, octets[1]!, octets[2]!, octets[3]!);
  }
  if (version === 6) {
    const g = ipv6Groups(trimmed);
    if (!g) return true;
    const v4At = (hi: number, lo: number) => isPrivateV4(hi >> 8, hi & 0xff, lo >> 8, lo & 0xff);
    const firstFiveZero = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
    if (firstFiveZero && g[5] === 0 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
    if (firstFiveZero && g[5] === 0xffff) return v4At(g[6]!, g[7]!);
    if (firstFiveZero && g[5] === 0) return v4At(g[6]!, g[7]!);
    if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
      return v4At(g[6]!, g[7]!);
    }
    if (g[0] === 0x2002) return v4At(g[1]!, g[2]!);
    if ((g[0]! & 0xe000) !== 0x2000) return true;
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
    if (g[0] === 0x2001 && g[1] === 0x0000) return true;
    if (g[0] === 0x2001 && g[1] === 0x0002 && g[2] === 0) return true;
    if (g[0] === 0x2001 && ((g[1]! & 0xfff0) === 0x0010 || (g[1]! & 0xfff0) === 0x0020)) return true;
    return false;
  }
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "instance-data",
  "kubernetes.default",
  "kubernetes.default.svc",
]);

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain", ".home.arpa", ".lan", ".corp", ".svc"];

async function defaultLookup(hostname: string): Promise<LookupAddress[]> {
  return dns.lookup(hostname, { all: true, verbatim: true });
}

function stripBrackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

export async function validateTargetUrl(
  rawUrl: string,
  options: { allowPrivate: boolean; lookup?: LookupFn },
): Promise<{ url: URL; addresses: LookupAddress[] }> {
  const trimmed = rawUrl.trim();
  if (!trimmed) throw new ProxyError(400, "INVALID_URL", "A storefront URL is required.");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new ProxyError(400, "INVALID_URL", "Enter a valid http(s) storefront URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ProxyError(400, "INVALID_URL", "Only http:// and https:// URLs can be audited.");
  }
  if (url.username || url.password) {
    throw new ProxyError(400, "INVALID_URL", "URLs with embedded credentials are not allowed.");
  }
  const hostRaw = stripBrackets(url.hostname.toLowerCase()).replace(/\.$/, "");
  if (!hostRaw) throw new ProxyError(400, "INVALID_URL", "The URL is missing a hostname.");

  if (!options.allowPrivate) {
    if (url.port && url.port !== "80" && url.port !== "443") {
      throw new ProxyError(403, "BLOCKED_PORT", "Only standard web ports (80 and 443) are allowed.");
    }
    if (
      BLOCKED_HOSTNAMES.has(hostRaw) ||
      BLOCKED_HOST_SUFFIXES.some((suffix) => hostRaw.endsWith(suffix)) ||
      hostRaw === "localhost.localdomain"
    ) {
      throw new ProxyError(403, "BLOCKED_ADDRESS", "Local and internal hostnames cannot be fetched.");
    }
  }

  const literalFamily = net.isIP(hostRaw);
  if (literalFamily !== 0) {
    if (!options.allowPrivate && isPrivateAddress(hostRaw)) {
      throw new ProxyError(403, "BLOCKED_ADDRESS", "Private, loopback and reserved IP addresses cannot be fetched.");
    }
    return { url, addresses: [{ address: hostRaw, family: literalFamily }] };
  }

  let addresses: LookupAddress[];
  try {
    addresses = await (options.lookup ?? defaultLookup)(hostRaw);
  } catch {
    throw new ProxyError(502, "DNS_ERROR", "The storefront hostname could not be resolved.");
  }
  if (addresses.length === 0) {
    throw new ProxyError(502, "DNS_ERROR", "The storefront hostname did not resolve to any address.");
  }
  if (!options.allowPrivate && addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new ProxyError(403, "BLOCKED_ADDRESS", "This hostname resolves to a private or reserved network address.");
  }
  return { url, addresses };
}

function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function decodeBody(buffer: Buffer, contentType: string): string {
  const charset = /charset\s*=\s*"?([^";\s]+)"?/i.exec(contentType)?.[1]?.trim();
  if (charset) {
    try {
      return new TextDecoder(charset).decode(buffer);
    } catch {
      // Unknown charset label: fall back to UTF-8.
    }
  }
  return buffer.toString("utf8");
}

interface RawResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer | null;
  location: string | null;
}

function requestOnce(
  url: URL,
  addresses: LookupAddress[],
  options: ProxyOptions,
  timeoutMs: number,
): Promise<RawResponse> {
  return new Promise<RawResponse>((resolve, reject) => {
    let settled = false;
    const finish = (error: ProxyError | null, value?: RawResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value!);
    };

    const pinnedLookup = ((_hostname: string, lookupOptions: { all?: boolean }, callback: (...args: unknown[]) => void) => {
      if (lookupOptions && lookupOptions.all) {
        callback(null, addresses);
        return;
      }
      const first = addresses[0]!;
      callback(null, first.address, first.family);
    }) as unknown as LookupFunction;

    const transport = url.protocol === "https:" ? https.request : http.request;
    const request = transport(
      url,
      {
        method: "GET",
        lookup: pinnedLookup,
        headers: {
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "accept-encoding": "gzip, deflate, br",
          "accept-language": "en-US,en;q=0.8",
          "user-agent": options.userAgent ?? "ShopGradeBot/1.0 (storefront audit; self-hosted)",
          connection: "close",
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const headers: Record<string, string> = {};
        for (const [key, value] of Object.entries(response.headers)) {
          const normalized = headerValue(value);
          if (normalized) headers[key.toLowerCase()] = normalized;
        }
        if (status >= 300 && status < 400) {
          response.resume();
          finish(null, { status, headers, body: null, location: headers.location ?? null });
          return;
        }
        if (status < 200 || status >= 300) {
          response.resume();
          finish(new ProxyError(502, "UPSTREAM_STATUS", `The storefront responded with HTTP ${status}.`));
          return;
        }
        const contentType = headers["content-type"] ?? "";
        if (contentType && !/html|xml|text\/plain/i.test(contentType)) {
          response.resume();
          finish(new ProxyError(422, "NOT_HTML", `The URL returned ${contentType.split(";")[0]} instead of HTML.`));
          return;
        }
        const declaredLength = Number.parseInt(headers["content-length"] ?? "", 10);
        const encoded = headers["content-encoding"]?.toLowerCase() ?? "";
        if (!encoded && Number.isFinite(declaredLength) && declaredLength > options.maxBytes) {
          response.destroy();
          finish(new ProxyError(413, "HTML_TOO_LARGE", `The page HTML exceeds the ${Math.round(options.maxBytes / 1024)} KB proxy limit.`));
          return;
        }

        let stream: NodeJS.ReadableStream = response;
        try {
          if (encoded === "gzip" || encoded === "x-gzip") stream = response.pipe(zlib.createGunzip());
          else if (encoded === "deflate") stream = response.pipe(zlib.createInflate());
          else if (encoded === "br") stream = response.pipe(zlib.createBrotliDecompress());
          else if (encoded && encoded !== "identity") {
            response.destroy();
            finish(new ProxyError(502, "UNSUPPORTED_ENCODING", "The storefront used an unsupported content encoding."));
            return;
          }
        } catch {
          response.destroy();
          finish(new ProxyError(502, "DECOMPRESSION_FAILED", "The storefront response could not be decompressed."));
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        stream.on("data", (chunk: Buffer | string) => {
          const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
          total += buffer.length;
          if (total > options.maxBytes) {
            response.destroy();
            (stream as unknown as { destroy?: () => void }).destroy?.();
            finish(new ProxyError(413, "HTML_TOO_LARGE", `The page HTML exceeds the ${Math.round(options.maxBytes / 1024)} KB proxy limit.`));
            return;
          }
          chunks.push(buffer);
        });
        stream.on("end", () => {
          finish(null, { status, headers, body: Buffer.concat(chunks), location: null });
        });
        stream.on("error", () => {
          response.destroy();
          finish(new ProxyError(502, "UPSTREAM_STREAM_ERROR", "The storefront response was interrupted."));
        });
      },
    );

    const timer = setTimeout(() => {
      request.destroy();
      finish(new ProxyError(504, "UPSTREAM_TIMEOUT", "The storefront took too long to respond."));
    }, Math.max(250, timeoutMs));

    request.on("error", (error: NodeJS.ErrnoException) => {
      const code = error.code ?? "NETWORK_ERROR";
      finish(new ProxyError(502, "UPSTREAM_UNREACHABLE", `Could not reach the storefront (${code}).`));
    });
    request.end();
  });
}

export async function fetchStoreHtml(rawUrl: string, options: ProxyOptions): Promise<StoreFetchResult> {
  const started = Date.now();
  const deadline = started + options.timeoutMs;
  const maxRedirects = options.maxRedirects ?? 5;
  let current = rawUrl.trim();
  let redirects = 0;

  for (;;) {
    const { url, addresses } = await validateTargetUrl(current, options);
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new ProxyError(504, "UPSTREAM_TIMEOUT", "The storefront took too long to respond.");
    const response = await requestOnce(url, addresses, options, remaining);
    if (response.location) {
      if (redirects >= maxRedirects) {
        throw new ProxyError(502, "TOO_MANY_REDIRECTS", "The storefront redirected too many times.");
      }
      let next: URL;
      try {
        next = new URL(response.location, url);
      } catch {
        throw new ProxyError(502, "BAD_REDIRECT", "The storefront returned an invalid redirect location.");
      }
      if (next.protocol !== "http:" && next.protocol !== "https:") {
        throw new ProxyError(403, "BLOCKED_REDIRECT", "Redirects to non-web protocols are blocked.");
      }
      redirects += 1;
      current = next.href;
      continue;
    }
    const body = response.body ?? Buffer.alloc(0);
    const html = decodeBody(body, response.headers["content-type"] ?? "");
    return {
      url: rawUrl.trim(),
      finalUrl: url.href,
      status: response.status,
      html,
      headers: sanitizeHeaders(response.headers),
      bytes: body.length,
      elapsedMs: Date.now() - started,
      redirects,
    };
  }
}
