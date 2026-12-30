import { describe, expect, it } from "vitest";
import { redactUrl, sanitizeHeaders, snapshotFromHtml } from "../src/index";
import { GOOD_SHOPIFY_HTML, GOOD_URL } from "./fixtures";

describe("snapshotFromHtml", () => {
  it("extracts SEO, media, scripts, links and JSON-LD from a Shopify storefront", () => {
    const snapshot = snapshotFromHtml(GOOD_SHOPIFY_HTML, {
      url: GOOD_URL,
      httpHeaders: { "x-shopify-stage": "production", "set-cookie": "secret=1", server: "cloudflare", "x-secret": "nope" },
    });
    expect(snapshot.url).toBe("https://northwind.example/collections/all");
    expect(snapshot.host).toBe("northwind.example");
    expect(snapshot.protocol).toBe("https");
    expect(snapshot.lang).toBe("en");
    expect(snapshot.title).toBe("Northwind Goods | Everyday essentials, graded better");
    expect(snapshot.metaDescription?.length).toBeGreaterThan(70);
    expect(snapshot.metaRobots).toBe("index, follow");
    expect(snapshot.viewport).toContain("width=device-width");
    expect(snapshot.canonical).toBe(GOOD_URL);
    expect(snapshot.hasFavicon).toBe(true);
    expect(snapshot.og).toMatchObject({ title: "Northwind Goods", type: "website" });
    expect(snapshot.twitterCard).toBe("summary_large_image");
    expect(snapshot.preconnects).toEqual(["https://cdn.shopify.com/"]);
    expect(snapshot.stylesheets).toHaveLength(1);
    expect(snapshot.stylesheets[0]).toMatchObject({ isBlocking: true, isThirdParty: true });
    expect(snapshot.h1s).toEqual(["Everyday essentials, graded better"]);
    expect(snapshot.images).toHaveLength(2);
    expect(snapshot.images[0]).toMatchObject({
      width: 1200,
      height: 800,
      alt: "Northwind seasonal collection",
      loading: "eager",
      isPixel: false,
    });
    expect(snapshot.images[1]?.loading).toBe("lazy");
    const externalScripts = snapshot.scripts.filter((script) => script.src);
    expect(externalScripts.map((script) => script.isBlocking)).toEqual([false, false]);
    expect(externalScripts.some((script) => script.src?.includes("klaviyo") && script.isThirdParty)).toBe(true);
    expect(snapshot.inlineScriptText).toContain("Shopify.theme");
    expect(snapshot.inlineScriptBytes).toBeGreaterThan(0);
    expect(snapshot.links.filter((link) => link.internal).length).toBeGreaterThanOrEqual(5);
    expect(snapshot.links.every((link) => link.href.length > 0)).toBe(true);
    expect(snapshot.jsonLd.types).toEqual(expect.arrayContaining(["Organization", "Product"]));
    expect(snapshot.jsonLd.validBlocks).toBe(1);
    expect(snapshot.jsonLd.invalidBlocks).toBe(0);
    expect(snapshot.jsonLd.product).toEqual({
      present: true,
      valid: true,
      hasName: true,
      hasPrice: true,
      hasAvailability: true,
      hasBrand: true,
    });
    expect(snapshot.shopify.detected).toBe(true);
    expect(snapshot.shopify.theme.name).toBe("Dawn");
    expect(snapshot.shopify.customerPrivacyApi).toBe(true);
    expect(snapshot.httpHeaders).toEqual({ "x-shopify-stage": "production", server: "cloudflare" });
    expect(snapshot.shopify.shopifySections).toBeGreaterThanOrEqual(1);
  });

  it("handles protocol-relative URLs, lazy data-src images, tracking pixels and invalid JSON-LD", () => {
    const html = `<!doctype html><html lang="en-US"><head>
      <link rel="canonical" href="//shop.example/products/hat">
      <link rel="preconnect" href="https://cdn.shopify.com">
      <script type="application/ld+json">{ not json </script>
      <script type="application/ld+json">{"@type":"Product","name":"Hat","offers":[{"price":32,"availability":"InStock"}]}</script>
      </head><body>
      <img data-src="//cdn.shopify.com/hat.jpg" alt="">
      <img src="https://www.facebook.com/tr?id=1" width="1" height="1">
      <img src="data:image/gif;base64,R0lGOD" width="2" height="2">
      <a href="mailto:hi@shop.example">Mail</a>
      <a href="#top">Top</a>
      <a href="javascript:void(0)">Nope</a>
      <a href="https://shop.example/pages/about" aria-label="About us"></a>
    </body></html>`;
    const snapshot = snapshotFromHtml(html, { url: "https://shop.example/products/hat" });
    expect(snapshot.canonical).toBe("https://shop.example/products/hat");
    expect(snapshot.lang).toBe("en-US");
    expect(snapshot.images).toHaveLength(3);
    expect(snapshot.images[0]?.src).toBe("https://cdn.shopify.com/hat.jpg");
    expect(snapshot.images[0]?.alt).toBe("");
    expect(snapshot.images[1]?.isPixel).toBe(true);
    expect(snapshot.images[2]?.isPixel).toBe(true);
    expect(snapshot.links).toHaveLength(1);
    expect(snapshot.links[0]).toMatchObject({ text: "About us", internal: true });
    expect(snapshot.jsonLd.validBlocks).toBe(1);
    expect(snapshot.jsonLd.invalidBlocks).toBe(1);
    expect(snapshot.jsonLd.product).toMatchObject({ hasName: true, hasPrice: true, hasAvailability: true, hasBrand: false });
    expect(snapshot.shopify.shopifyCdnAssets).toBe(1);
    expect(snapshot.title).toBeNull();
  });

  it("works without a URL (raw HTML snapshot)", () => {
    const snapshot = snapshotFromHtml(`<html><body><h1>Hello</h1><a href="/x">X</a><img src="/a.png"></body></html>`);
    expect(snapshot.url).toBeNull();
    expect(snapshot.host).toBeNull();
    expect(snapshot.protocol).toBeNull();
    expect(snapshot.links[0]?.internal).toBe(true);
    expect(snapshot.shopify.detected).toBe(false);
  });

  it("strips query strings and credentials from report URLs", () => {
    expect(redactUrl("https://user:pass@shop.example/collections/all?email=a@b.com#frag")).toBe(
      "https://shop.example/collections/all",
    );
    expect(redactUrl("javascript:alert(1)")).toBeNull();
    expect(redactUrl(null)).toBeNull();
  });

  it("only keeps allow-listed response headers", () => {
    expect(
      sanitizeHeaders({
        "Content-Type": "text/html; charset=utf-8",
        "X-Shopify-Shop-Id": "1",
        Authorization: "Bearer x",
        "X-Custom": "drop",
        "Set-Cookie": "a=b",
      }),
    ).toEqual({ "content-type": "text/html; charset=utf-8", "x-shopify-shop-id": "1" });
    expect(sanitizeHeaders(undefined)).toEqual({});
  });
});
