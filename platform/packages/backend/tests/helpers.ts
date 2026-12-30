import { createTRPCClient, httpLink } from "@trpc/client";
import type { FastifyInstance } from "fastify";
import { auditHtml, type AuditReport } from "@shopgrade/core";
import { buildApp, type BuildAppOptions } from "../src/app";
import { loadConfig, type AppConfig } from "../src/config";
import type { AppRouter } from "../src/router";

export const TEST_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Test Storefront | Everyday goods delivered fast</title>
  <meta name="description" content="Shop tested everyday goods with transparent pricing, fast delivery and easy returns at Test Storefront.">
  <link rel="canonical" href="https://test-store.example/">
  <script>Shopify.theme = {"name":"Dawn","id":123,"role":"main"};</script>
  <script src="https://cdn.shopify.com/s/files/theme.js" defer></script>
</head>
<body>
  <div id="shopify-section-header" class="shopify-section"><a href="/collections/all">Shop</a></div>
  <main><h1>Everyday goods</h1><img src="https://cdn.shopify.com/s/files/a.webp" alt="A product" width="600" height="400"></main>
  <footer><a href="/policies/privacy-policy">Privacy</a></footer>
</body>
</html>`;

export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: "test",
    WEB_ORIGIN: "http://localhost:5173",
    ...overrides,
  });
}

export function makeReport(id: string, overrides: Partial<AuditReport> = {}): AuditReport {
  const report = auditHtml(TEST_HTML, {
    url: "https://test-store.example/products/tote?email=secret@example.com#frag",
    mode: "live",
    id,
    now: Date.UTC(2026, 11, 1, 12, 0, 0),
    probe: { lcpMs: 1900, cls: 0.02, tbtMs: 80, navigation: { ttfbMs: 280 } },
  });
  return { ...report, ...overrides };
}

export function trpcFetch(app: FastifyInstance): typeof fetch {
  const customFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(rawUrl);
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const source = init.headers instanceof Headers ? init.headers : new Headers(init.headers as HeadersInit);
      source.forEach((value, key) => {
        headers[key] = value;
      });
    }
    const payload = typeof init?.body === "string" ? init.body : undefined;
    const response = await app.inject({
      method: (init?.method ?? "GET").toUpperCase() as "GET" | "POST",
      url: `${parsed.pathname}${parsed.search}`,
      headers,
      payload,
    });
    const responseHeaders = new Headers();
    for (const [key, value] of Object.entries(response.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) for (const item of value) responseHeaders.append(key, String(item));
      else responseHeaders.set(key, String(value));
    }
    return new Response(response.body, { status: response.statusCode, headers: responseHeaders });
  };
  return customFetch as typeof fetch;
}

export async function createTestClient(options: Partial<BuildAppOptions> & { config?: AppConfig } = {}) {
  const config = options.config ?? testConfig();
  const app = await buildApp({ ...options, config });
  const client = createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: "http://localhost/trpc",
        fetch: trpcFetch(app),
      }),
    ],
  });
  return { app, client, config };
}
