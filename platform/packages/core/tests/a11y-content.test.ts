import { describe, expect, it } from "vitest";
import { auditHtml, snapshotFromHtml, type AuditCheckResult } from "../src/index";
import { GOOD_PROBE, GOOD_SHOPIFY_HTML, GOOD_URL } from "./fixtures";

function byId(checks: readonly AuditCheckResult[]): Map<string, AuditCheckResult> {
  return new Map(checks.map((check) => [check.id, check]));
}

const BAD_A11Y_HTML = `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
  <title>Accessibility problems</title>
</head>
<body>
  <div aria-hidden="true"><button>Hidden action</button></div>
  <h1>Welcome</h1>
  <h3>Skipped heading level</h3>
  <img src="/banner.jpg" alt="banner.jpg">
  <form>
    <input type="email" name="email">
    <select name="size"><option>M</option></select>
    <textarea name="notes"></textarea>
    <button><svg viewBox="0 0 10 10"></svg></button>
    <a href="/account"></a>
  </form>
  <a href="/x" tabindex="2">Positive tabindex</a>
</body>
</html>`;

const GOOD_A11Y_FORM_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Accessible form page for tests</title>
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <main id="main">
    <h1>Contact us</h1>
    <h2>Send a message</h2>
    <h3>Order questions</h3>
    <form>
      <label for="email">Email</label><input id="email" type="email" name="email">
      <label>Message <textarea name="message"></textarea></label>
      <label for="topic">Topic</label><select id="topic" name="topic"><option>Order</option></select>
      <input type="search" name="q" aria-label="Search products">
      <button type="submit">Send</button>
    </form>
  </main>
</body>
</html>`;

const BAD_CONTENT_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta property="og:image" content="/relative-og.jpg">
  <script type="application/ld+json">{ broken json </script>
</head>
<body>
  <a href="#">Shop now</a>
  <a href="javascript:void(0)">Open menu</a>
  <a href="/products/a">Click here</a>
  <a href="/products/b">Read more</a>
  <a href="/products/c">Learn more</a>
  <a href="https://external.example/x" target="_blank">Partner</a>
  <a href="https://external.example/y" target="_blank" rel="noopener">Good partner</a>
  <a href="/collections/sale" rel="nofollow">Sale</a>
</body>
</html>`;

const COMPLETE_SCHEMA_HEAD = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Northwind"},{"@type":"Product","name":"Tote","offers":{"@type":"Offer","price":"48.00","priceCurrency":"USD","availability":"https://schema.org/InStock"}}]}</script>`;

function htmlWith(head: string, body = "<main><h1>Test page heading</h1></main>"): string {
  return `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1">${head}</head><body>${body}</body></html>`;
}

describe("accessibility check pack", () => {
  it("passes every accessibility check on the healthy storefront fixture", () => {
    const report = auditHtml(GOOD_SHOPIFY_HTML, { url: GOOD_URL, probe: GOOD_PROBE });
    const accessibility = report.checks.filter((check) => check.category === "accessibility");
    expect(accessibility).toHaveLength(7);
    expect(accessibility.every((check) => check.status === "pass")).toBe(true);
  });

  it("flags missing lang, unlabeled fields, heading jumps, missing landmarks, focus/ARIA issues and blocked zoom", () => {
    const report = auditHtml(BAD_A11Y_HTML, { url: "https://bad-a11y.example/" });
    const checks = byId(report.checks);
    expect(checks.get("a11y.document-lang")?.status).toBe("fail");
    expect(checks.get("a11y.image-alt")?.status).toBe("fail");
    expect(checks.get("a11y.form-labels")?.status).toBe("fail");
    expect(checks.get("a11y.form-labels")?.summary).toContain("3 of 3");
    expect(checks.get("a11y.heading-order")?.status).toBe("warn");
    expect(checks.get("a11y.landmarks")?.status).toBe("fail");
    expect(checks.get("a11y.focus-aria")?.status).toBe("fail");
    expect(checks.get("a11y.viewport-zoom")?.status).toBe("fail");
    const accessibility = report.score.categories.find((category) => category.category === "accessibility");
    expect(accessibility?.score).not.toBeNull();
    expect(accessibility?.status).toBe("fail");
    expect(accessibility?.label).toBe("Accessibility");
  });

  it("accepts label[for], wrapping labels, aria-label and visible button text", () => {
    const report = auditHtml(GOOD_A11Y_FORM_HTML, { url: "https://a11y-form.example/contact" });
    const checks = byId(report.checks);
    expect(checks.get("a11y.document-lang")?.status).toBe("pass");
    expect(checks.get("a11y.form-labels")?.status).toBe("pass");
    expect(checks.get("a11y.form-labels")?.evidence[0]?.value).toBe("4");
    expect(checks.get("a11y.heading-order")?.status).toBe("pass");
    expect(checks.get("a11y.landmarks")?.status).toBe("pass");
    expect(checks.get("a11y.focus-aria")?.status).toBe("pass");
    expect(checks.get("a11y.viewport-zoom")?.status).toBe("pass");
    expect(checks.get("a11y.image-alt")?.status).toBe("skip");
  });

  it("extracts headings, landmarks, form controls and unnamed controls into the snapshot", () => {
    const snapshot = snapshotFromHtml(BAD_A11Y_HTML, { url: "https://bad-a11y.example/" });
    expect(snapshot.accessibility.headings.map((heading) => heading.level)).toEqual([1, 3]);
    expect(snapshot.accessibility.formControls).toHaveLength(3);
    expect(snapshot.accessibility.formControls.every((control) => !control.hasLabel)).toBe(true);
    expect(snapshot.accessibility.hasMainLandmark).toBe(false);
    expect(snapshot.accessibility.hasSkipLink).toBe(false);
    expect(snapshot.accessibility.positiveTabindexCount).toBe(1);
    expect(snapshot.accessibility.ariaHiddenFocusableCount).toBe(1);
    expect(snapshot.accessibility.unnamedControls).toHaveLength(2);
    expect(snapshot.accessibility.viewportBlocksZoom).toBe(true);
  });
});

describe("content check pack", () => {
  it("passes every content check on the healthy storefront fixture", () => {
    const report = auditHtml(GOOD_SHOPIFY_HTML, { url: GOOD_URL, probe: GOOD_PROBE });
    const content = report.checks.filter((check) => check.category === "content");
    expect(content).toHaveLength(5);
    expect(content.every((check) => check.status === "pass")).toBe(true);
  });

  it("flags placeholder links, generic anchor text, link rel hygiene, invalid schema and relative og:image", () => {
    const report = auditHtml(BAD_CONTENT_HTML, { url: "https://bad-content.example/" });
    const checks = byId(report.checks);
    expect(checks.get("content.link-targets")?.status).toBe("warn");
    expect(checks.get("content.link-targets")?.summary).toContain("2 link(s)");
    expect(checks.get("content.link-labels")?.status).toBe("fail");
    expect(checks.get("content.external-links")?.status).toBe("warn");
    expect(checks.get("content.schema-coverage")?.status).toBe("fail");
    expect(checks.get("content.social-image")?.status).toBe("fail");
    const content = report.score.categories.find((category) => category.category === "content");
    expect(content?.label).toBe("Content & links");
    expect(content?.status).toBe("fail");
  });

  it("evaluates schema coverage for Organization-only, incomplete Product and complete Product schema", () => {
    const orgOnly = auditHtml(htmlWith(`<script type="application/ld+json">{"@type":"Organization","name":"Northwind"}</script>`));
    expect(byId(orgOnly.checks).get("content.schema-coverage")?.status).toBe("pass");

    const incomplete = auditHtml(
      htmlWith(`<script type="application/ld+json">{"@graph":[{"@type":"Organization","name":"Northwind"},{"@type":"Product","name":"Tote","offers":{"@type":"Offer"}}]}</script>`),
    );
    expect(byId(incomplete.checks).get("content.schema-coverage")?.status).toBe("fail");

    const complete = auditHtml(htmlWith(COMPLETE_SCHEMA_HEAD));
    expect(byId(complete.checks).get("content.schema-coverage")?.status).toBe("pass");

    const none = auditHtml(htmlWith(""));
    expect(byId(none.checks).get("content.schema-coverage")?.status).toBe("fail");
  });

  it("scores og:image dimensions and alt text", () => {
    const good = auditHtml(
      htmlWith(
        `<meta property="og:image" content="https://cdn.example/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Northwind spring collection">`,
      ),
    );
    expect(byId(good.checks).get("content.social-image")?.status).toBe("pass");

    const noAlt = auditHtml(
      htmlWith(`<meta property="og:image" content="https://cdn.example/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`),
    );
    expect(byId(noAlt.checks).get("content.social-image")?.status).toBe("warn");

    const small = auditHtml(
      htmlWith(
        `<meta property="og:image" content="https://cdn.example/og.jpg"><meta property="og:image:width" content="400"><meta property="og:image:height" content="200"><meta property="og:image:alt" content="Small card">`,
      ),
    );
    expect(byId(small.checks).get("content.social-image")?.status).toBe("warn");

    const missing = auditHtml(htmlWith(""));
    expect(byId(missing.checks).get("content.social-image")?.status).toBe("fail");
  });

  it("keeps new checks deterministic and requires no network", () => {
    const first = auditHtml(BAD_CONTENT_HTML, { url: "https://bad-content.example/", now: 1_700_000_000_000, id: "aud_det" });
    const second = auditHtml(BAD_CONTENT_HTML, { url: "https://bad-content.example/", now: 1_700_000_000_001, id: "aud_det" });
    expect(second.checks).toEqual(first.checks);
    const contentChecks = first.checks.filter((check) => check.category === "content" || check.category === "accessibility");
    expect(contentChecks).toHaveLength(12);
    for (const check of contentChecks) {
      expect(check.evidence.length).toBeLessThanOrEqual(24);
      expect(JSON.stringify(check)).not.toContain("<html");
    }
  });
});
