import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { getBrowserApi, hasBrowserApi } from "../src/browser";
import { isCollectResponse, isRunAuditRequest, isRunAuditResponse } from "../src/messages";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
interface ExtensionManifest {
  manifest_version: number;
  version: string;
  name: string;
  permissions: string[];
  host_permissions: string[];
  action: { default_popup: string };
  icons: Record<string, string>;
  content_scripts: Array<{
    matches: string[];
    js: string[];
    run_at: string;
  }>;
  content_security_policy: { extension_pages: string };
  background: Record<string, unknown>;
  minimum_chrome_version?: string;
  browser_specific_settings?: {
    gecko: {
      id: string;
      strict_min_version: string;
      data_collection_permissions: { required: string[] };
    };
  };
}

const packageJson = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };
const chrome = JSON.parse(readFileSync(path.join(root, "src/manifests/manifest.chrome.json"), "utf8")) as ExtensionManifest;
const firefox = JSON.parse(readFileSync(path.join(root, "src/manifests/manifest.firefox.json"), "utf8")) as ExtensionManifest;

describe("MV3 manifests", () => {
  it("uses the package version and minimal permissions in both browsers", () => {
    for (const manifest of [chrome, firefox]) {
      expect(manifest.manifest_version).toBe(3);
      expect(manifest.version).toBe(packageJson.version);
      expect(manifest.name).toContain("ShopGrade");
      expect(manifest.permissions).toEqual(["storage", "activeTab", "scripting"]);
      expect(manifest.host_permissions).toEqual(["http://*/*", "https://*/*"]);
      expect(manifest.action.default_popup).toBe("popup.html");
      expect(manifest.icons["128"]).toBe("icons/icon-128.png");
      expect(manifest.content_scripts).toHaveLength(1);
      expect(manifest.content_scripts[0]).toMatchObject({
        matches: ["http://*/*", "https://*/*"],
        js: ["content.js"],
        run_at: "document_start",
      });
      expect(manifest.content_security_policy.extension_pages).toContain("script-src 'self'");
      expect(JSON.stringify(manifest)).not.toContain("http://localhost");
    }
  });

  it("uses a service worker on Chrome and background scripts + gecko settings on Firefox", () => {
    expect(chrome.background).toEqual({ service_worker: "background.js" });
    expect(chrome.minimum_chrome_version).toBe("114");
    expect(chrome.browser_specific_settings).toBeUndefined();
    expect(firefox.background).toEqual({ scripts: ["background.js"] });
    expect(firefox.browser_specific_settings.gecko.id).toBe("shopgrade@shopgrade.dev");
    expect(firefox.browser_specific_settings.gecko.strict_min_version).toBe("115.0");
    expect(firefox.browser_specific_settings.gecko.data_collection_permissions).toEqual({ required: ["none"] });
    expect(firefox.minimum_chrome_version).toBeUndefined();
  });
});

describe("browser API feature detection", () => {
  const originalBrowser = (globalThis as Record<string, unknown>).browser;
  const originalChrome = (globalThis as Record<string, unknown>).chrome;

  afterEach(() => {
    if (originalBrowser === undefined) delete (globalThis as Record<string, unknown>).browser;
    else (globalThis as Record<string, unknown>).browser = originalBrowser;
    if (originalChrome === undefined) delete (globalThis as Record<string, unknown>).chrome;
    else (globalThis as Record<string, unknown>).chrome = originalChrome;
  });

  it("prefers browser.* and falls back to chrome.*", () => {
    const firefoxLike = { runtime: { getURL: (p: string) => `moz-extension://id/${p}` }, storage: { local: {} } };
    const chromeLike = { runtime: { getURL: (p: string) => `chrome-extension://id/${p}` }, storage: { local: {} } };
    (globalThis as Record<string, unknown>).browser = firefoxLike;
    (globalThis as Record<string, unknown>).chrome = chromeLike;
    expect(getBrowserApi().runtime.getURL("popup.html")).toBe("moz-extension://id/popup.html");

    delete (globalThis as Record<string, unknown>).browser;
    expect(getBrowserApi().runtime.getURL("popup.html")).toBe("chrome-extension://id/popup.html");
    expect(hasBrowserApi()).toBe(true);

    delete (globalThis as Record<string, unknown>).chrome;
    expect(hasBrowserApi()).toBe(false);
    expect(() => getBrowserApi()).toThrow(/not available/);
  });
});

describe("runtime message guards", () => {
  it("validates collect, run-audit request and response shapes", () => {
    expect(isRunAuditRequest({ type: "SHOPGRADE_RUN_AUDIT", tabId: 7 })).toBe(true);
    expect(isRunAuditRequest({ type: "SHOPGRADE_RUN_AUDIT", tabId: -1 })).toBe(false);
    expect(isRunAuditRequest({ type: "SHOPGRADE_RUN_AUDIT", tabId: "7" })).toBe(false);
    expect(isRunAuditRequest({ type: "OTHER", tabId: 7 })).toBe(false);
    expect(isRunAuditRequest(null)).toBe(false);

    expect(isCollectResponse({ ok: true, html: "<html></html>", url: "https://x.example/", title: "X", probe: {}, mutations: {}, collectedAt: "2026-01-01T00:00:00Z" })).toBe(true);
    expect(isCollectResponse({ ok: false, code: "PAGE_TOO_LARGE", message: "Too large" })).toBe(true);
    expect(isCollectResponse({ ok: true, html: 42, url: "https://x.example/" })).toBe(false);
    expect(isCollectResponse("nope")).toBe(false);

    expect(isRunAuditResponse({ ok: true, summary: { id: "aud_1", overall: 90 } })).toBe(true);
    expect(isRunAuditResponse({ ok: true, summary: {} })).toBe(false);
    expect(isRunAuditResponse({ ok: false, code: "UNSUPPORTED_PAGE", message: "No" })).toBe(true);
    expect(isRunAuditResponse({ ok: false })).toBe(false);
  });
});
