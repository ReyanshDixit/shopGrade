import http from "node:http";
import { gzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ProxyError, fetchStoreHtml, isPrivateAddress, validateTargetUrl } from "../src/proxy";

describe("isPrivateAddress", () => {
  it("blocks loopback, RFC1918, link-local, CGNAT and metadata addresses", () => {
    const blocked = [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
      "192.0.2.10",
      "198.51.100.4",
      "203.0.113.9",
      "::1",
      "::",
      "fe80::1",
      "fc00::1",
      "fd12:3456::1",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "::ffff:169.254.169.254",
      "2001:db8::1",
      "2001::1",
      "2002:7f00:1::1",
      "64:ff9b::a00:1",
    ];
    for (const ip of blocked) expect(isPrivateAddress(ip), ip).toBe(true);
  });

  it("allows public IPv4 and IPv6 addresses", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "2a00:1450:4001:80f::200e"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it("treats malformed or non-IP input as private", () => {
    expect(isPrivateAddress("not-an-ip")).toBe(true);
    expect(isPrivateAddress("999.1.1.1")).toBe(true);
    expect(isPrivateAddress("[::1]")).toBe(true);
  });
});

describe("validateTargetUrl", () => {
  const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];

  it("rejects non-http protocols, credentials and malformed URLs", async () => {
    await expect(validateTargetUrl("javascript:alert(1)", { allowPrivate: false })).rejects.toMatchObject({ code: "INVALID_URL" });
    await expect(validateTargetUrl("file:///etc/passwd", { allowPrivate: false })).rejects.toMatchObject({ code: "INVALID_URL" });
    await expect(validateTargetUrl("https://user:pass@example.com", { allowPrivate: false })).rejects.toMatchObject({
      code: "INVALID_URL",
    });
    await expect(validateTargetUrl("", { allowPrivate: false })).rejects.toMatchObject({ code: "INVALID_URL" });
  });

  it("blocks localhost, internal hostnames and non-standard ports", async () => {
    for (const url of [
      "http://localhost:3000/",
      "http://127.0.0.1/",
      "http://[::1]/",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/",
      "http://shop.local/",
      "https://example.com:8443/",
    ]) {
      await expect(validateTargetUrl(url, { allowPrivate: false, lookup: publicLookup }), url).rejects.toBeInstanceOf(ProxyError);
    }
  });

  it("blocks hostnames that resolve to private addresses (DNS rebinding guard)", async () => {
    const mixedLookup = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ];
    await expect(
      validateTargetUrl("https://rebind.example/", { allowPrivate: false, lookup: mixedLookup }),
    ).rejects.toMatchObject({ code: "BLOCKED_ADDRESS", statusCode: 403 });
  });

  it("allows private targets and custom ports only when allowPrivate is enabled", async () => {
    const result = await validateTargetUrl("http://127.0.0.1:4317/", { allowPrivate: true });
    expect(result.addresses[0]?.address).toBe("127.0.0.1");
  });
});

describe("fetchStoreHtml", () => {
  let server: http.Server;
  let port = 0;
  beforeAll(async () => {
    server = http.createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/redirect") {
        response.writeHead(302, { location: "/final" });
        response.end();
        return;
      }
      if (url.pathname === "/final" || url.pathname === "/") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8", "x-secret": "do-not-echo" });
        response.end("<!doctype html><html><head><title>Local test</title></head><body><h1>Hello</h1></body></html>");
        return;
      }
      if (url.pathname === "/gzip") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-encoding": "gzip" });
        response.end(gzipSync(Buffer.from("<!doctype html><html><body><h1>Compressed</h1></body></html>")));
        return;
      }
      if (url.pathname === "/large") {
        response.writeHead(200, { "content-type": "text/html" });
        response.end(`<html><body>${"a".repeat(200_000)}</body></html>`);
        return;
      }
      if (url.pathname === "/json") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end("{}");
        return;
      }
      if (url.pathname === "/slow") {
        setTimeout(() => {
          response.writeHead(200, { "content-type": "text/html" });
          response.end("<html></html>");
        }, 500);
        return;
      }
      if (url.pathname === "/status") {
        response.writeHead(503, { "content-type": "text/html" });
        response.end("down");
        return;
      }
      if (url.pathname === "/js-redirect") {
        response.writeHead(302, { location: "javascript:alert(1)" });
        response.end();
        return;
      }
      if (url.pathname === "/loop") {
        response.writeHead(302, { location: "/loop" });
        response.end();
        return;
      }
      response.writeHead(404);
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const baseOptions = () => ({ allowPrivate: true, timeoutMs: 2_000, maxBytes: 50_000 });

  it("fetches HTML, follows redirects and sanitizes response headers", async () => {
    const result = await fetchStoreHtml(`http://127.0.0.1:${port}/redirect`, baseOptions());
    expect(result.status).toBe(200);
    expect(result.redirects).toBe(1);
    expect(result.finalUrl).toContain("/final");
    expect(result.html).toContain("Local test");
    expect(result.headers["x-secret"]).toBeUndefined();
    expect(result.headers["content-type"]).toContain("text/html");
  });

  it("decompresses gzip responses", async () => {
    const result = await fetchStoreHtml(`http://127.0.0.1:${port}/gzip`, baseOptions());
    expect(result.html).toContain("Compressed");
  });

  it("rejects oversized, non-HTML, upstream error, slow and unsafe redirect responses", async () => {
    await expect(fetchStoreHtml(`http://127.0.0.1:${port}/large`, baseOptions())).rejects.toMatchObject({ code: "HTML_TOO_LARGE" });
    await expect(fetchStoreHtml(`http://127.0.0.1:${port}/json`, baseOptions())).rejects.toMatchObject({ code: "NOT_HTML" });
    await expect(fetchStoreHtml(`http://127.0.0.1:${port}/status`, baseOptions())).rejects.toMatchObject({ code: "UPSTREAM_STATUS" });
    await expect(fetchStoreHtml(`http://127.0.0.1:${port}/slow`, { ...baseOptions(), timeoutMs: 100 })).rejects.toMatchObject({
      code: "UPSTREAM_TIMEOUT",
    });
    await expect(fetchStoreHtml(`http://127.0.0.1:${port}/js-redirect`, baseOptions())).rejects.toMatchObject({
      code: "BLOCKED_REDIRECT",
    });
    await expect(fetchStoreHtml(`http://127.0.0.1:${port}/loop`, baseOptions())).rejects.toMatchObject({ code: "TOO_MANY_REDIRECTS" });
  });

  it("blocks a loopback target when private access is disabled", async () => {
    await expect(
      fetchStoreHtml(`http://127.0.0.1:${port}/`, { ...baseOptions(), allowPrivate: false }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
