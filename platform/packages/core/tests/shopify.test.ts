import { describe, expect, it } from "vitest";
import { APP_SIGNATURES, detectShopify, TRACKER_SIGNATURES, type DetectionInput } from "../src/index";

function baseInput(overrides: Partial<DetectionInput> = {}): DetectionInput {
  return {
    url: "https://shop.example/",
    html: "",
    inlineScriptText: "",
    scriptSrcs: [],
    stylesheetHrefs: [],
    imageSrcs: [],
    linkHrefs: [],
    preconnects: [],
    shopifySections: 0,
    shopifyCdnAssets: 0,
    trackingPixelCount: 0,
    httpHeaders: {},
    ...overrides,
  };
}

describe("detectShopify heuristics", () => {
  it("detects a myshopify.com subdomain as a strong signal", () => {
    const result = detectShopify(baseInput({ url: "https://acme-coffee.myshopify.com/" }));
    expect(result.detected).toBe(true);
    expect(result.strongSignals).toContain("myshopify-subdomain");
    expect(result.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("detects Shopify from theme globals and parses the theme object", () => {
    const result = detectShopify(
      baseInput({
        inlineScriptText:
          'Shopify.theme = {"name":"Dawn","id":135871465569,"role":"main"}; Shopify.routes = { root: "/" };',
      }),
    );
    expect(result.detected).toBe(true);
    expect(result.strongSignals).toEqual(expect.arrayContaining(["shopify-theme-global", "shopify-js-global"]));
    expect(result.theme).toEqual({ name: "Dawn", id: "135871465569", role: "main" });
  });

  it("parses single-quoted theme objects and Shopify.theme.name fallbacks", () => {
    const singleQuoted = detectShopify(
      baseInput({ inlineScriptText: "Shopify.theme = { name: 'Impulse', id: 998877, role: 'main' };" }),
    );
    expect(singleQuoted.theme).toEqual({ name: "Impulse", id: "998877", role: "main" });

    const fallback = detectShopify(
      baseInput({ inlineScriptText: "Shopify.theme = null; Shopify.theme.name = 'Craft';" }),
    );
    expect(fallback.theme.name).toBe("Craft");
  });

  it("uses response headers as Shopify evidence", () => {
    const result = detectShopify(
      baseInput({
        httpHeaders: { "X-Shopify-Stage": "production", "X-Shopify-Shop-Id": "12345" },
      }),
    );
    expect(result.detected).toBe(true);
    expect(result.strongSignals).toContain("header:x-shopify-stage");
    expect(result.strongSignals).toContain("header:x-shopify-shop-id");
  });

  it("requires two weak signals when no strong signal exists", () => {
    const oneWeak = detectShopify(
      baseInput({ preconnects: ["https://cdn.shopify.com"], inlineScriptText: "var x = 1;" }),
    );
    expect(oneWeak.strongSignals).toHaveLength(0);
    expect(oneWeak.weakSignals).toEqual(["shopify-preconnect"]);
    expect(oneWeak.detected).toBe(false);

    const twoWeak = detectShopify(
      baseInput({
        preconnects: ["https://cdn.shopify.com"],
        linkHrefs: ["https://acme.myshopify.com/products/hat"],
      }),
    );
    expect(twoWeak.detected).toBe(true);
    expect(twoWeak.weakSignals).toEqual(expect.arrayContaining(["shopify-preconnect", "myshopify-url-reference"]));
    expect(twoWeak.confidence).toBeLessThan(0.4);
  });

  it("does not flag a non-Shopify page that merely mentions Shopify in copy", () => {
    const result = detectShopify(baseInput({ html: "<p>We migrated from another platform to Shopify last year.</p>" }));
    expect(result.detected).toBe(false);
    expect(result.confidence).toBe(0);
    expect(result.apps).toEqual([]);
    expect(result.trackers).toEqual([]);
  });

  it("counts Shopify CDN assets and section markup as strong signals", () => {
    const result = detectShopify(
      baseInput({
        url: null,
        imageSrcs: ["https://cdn.shopify.com/s/files/1/hero.jpg"],
        shopifySections: 4,
        shopifyCdnAssets: 3,
      }),
    );
    expect(result.detected).toBe(true);
    expect(result.strongSignals).toEqual(expect.arrayContaining(["shopify-cdn-assets", "shopify-section-markup"]));
    expect(result.shopifySections).toBe(4);
    expect(result.shopifyCdnAssets).toBe(3);
  });

  it("detects known apps across categories without duplicates", () => {
    const result = detectShopify(
      baseInput({
        scriptSrcs: [
          "https://static.klaviyo.com/onsite/js/klaviyo.js",
          "https://cdn.judge.me/widget.js",
          "https://staticw2.yotpo.com/widget.js",
          "https://config.gorgias.chat/bundle.js",
          "https://rechargepayments.com/loader.js",
          "https://x.klarna.com/k.js",
          "https://static.hotjar.com/c/hotjar-1.js",
          "https://cdn.shopify.com/theme.js",
        ],
        inlineScriptText: "klaviyo.com is also mentioned here",
      }),
    );
    const ids = result.apps.map((app) => app.id);
    expect(ids).toEqual(expect.arrayContaining(["klaviyo", "judge-me", "yotpo", "gorgias", "recharge", "klarna", "hotjar"]));
    expect(new Set(ids).size).toBe(ids.length);
    expect(result.apps.find((app) => app.id === "gorgias")?.category).toBe("support");
    expect(result.apps.find((app) => app.id === "yotpo")?.category).toBe("reviews");
    expect(result.apps.find((app) => app.id === "klarna")?.category).toBe("payments");
  });

  it("detects trackers and consent platforms", () => {
    const result = detectShopify(
      baseInput({
        scriptSrcs: [
          "https://connect.facebook.net/en_US/fbevents.js",
          "https://www.googletagmanager.com/gtag/js?id=G-TEST",
          "https://analytics.tiktok.com/i18n/pixel/events.js",
          "https://cdn.cookielaw.org/scripttemplates/otSDKStub.js",
        ],
        inlineScriptText: "fbq('init', '1234'); gtag('config', 'G-TEST'); window.OneTrust = window.OneTrust || [];",
      }),
    );
    const trackerIds = result.trackers.map((tracker) => tracker.id);
    expect(trackerIds).toEqual(expect.arrayContaining(["meta-pixel", "google-analytics", "tiktok-pixel"]));
    expect(result.consentSignals).toContain("OneTrust");
    expect(result.customerPrivacyApi).toBe(false);
  });

  it("recognizes the Shopify Customer Privacy API as a consent signal", () => {
    const result = detectShopify(
      baseInput({
        inlineScriptText:
          "Shopify.loadFeatures([{name:'consent-tracking-api',version:'0.1'}], function(e){}); window.Shopify.customerPrivacy.setTrackingConsent(true);",
      }),
    );
    expect(result.customerPrivacyApi).toBe(true);
    expect(result.consentSignals).toContain("Shopify Customer Privacy API");
  });

  it("keeps app and tracker signature ids unique", () => {
    expect(new Set(APP_SIGNATURES.map((signature) => signature.id)).size).toBe(APP_SIGNATURES.length);
    expect(new Set(TRACKER_SIGNATURES.map((signature) => signature.id)).size).toBe(TRACKER_SIGNATURES.length);
    expect(APP_SIGNATURES.every((signature) => signature.patterns.length > 0)).toBe(true);
  });
});
