import { auditHtml, type AuditReport, type RuntimeProbe } from "@shopgrade/core";

const HEALTHY_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Northwind Goods | Everyday essentials, graded better</title>
  <meta name="description" content="Shop verified everyday essentials at Northwind Goods with honest prices, live stock counts and free delivery over $75.">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="https://northwind.example/collections/all">
  <meta property="og:title" content="Northwind Goods">
  <meta property="og:description" content="Everyday essentials, graded better.">
  <meta property="og:image" content="https://cdn.shopify.com/s/files/og-cover.jpg">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preconnect" href="https://cdn.shopify.com">
  <link rel="stylesheet" href="https://cdn.shopify.com/s/files/1/0001/theme.css">
  <script>Shopify.theme = {"name":"Dawn","id":135871465569,"role":"main"}; Shopify.routes = {root:"/"}; Shopify.loadFeatures([{name:"consent-tracking-api",version:"0.1"}], function(){});</script>
  <script src="https://cdn.shopify.com/s/files/1/0001/theme.js" defer></script>
  <script src="https://static.klaviyo.com/onsite/js/klaviyo.js" defer></script>
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Northwind Goods","url":"https://northwind.example"},{"@type":"Product","name":"Everyday Tote","brand":{"@type":"Brand","name":"Northwind"},"offers":{"@type":"Offer","price":"48.00","priceCurrency":"USD","availability":"https://schema.org/InStock"}}]}</script>
</head>
<body>
  <div id="shopify-section-header" class="shopify-section"><a href="/collections/all">Shop all</a><a href="/collections/new">New arrivals</a><a href="/products/everyday-tote">Everyday tote</a><a href="/pages/about">Our story</a></div>
  <main>
    <h1>Everyday essentials, graded better</h1>
    <img src="https://cdn.shopify.com/s/files/hero.webp" width="1200" height="800" alt="Northwind seasonal collection" loading="eager">
    <img src="https://cdn.shopify.com/s/files/tote.webp" width="600" height="600" alt="Everyday tote in forest green" loading="lazy">
    <a href="/pages/contact">Contact us</a><a href="/collections/gifts">Gift ideas</a>
  </main>
  <footer><a href="/policies/privacy-policy">Privacy policy</a><a href="/policies/terms-of-service">Terms of service</a></footer>
</body>
</html>`;

const WEAK_HTML = `<!doctype html>
<html>
<head>
  <meta name="robots" content="noindex">
  <script src="https://connect.facebook.net/en_US/fbevents.js"></script>
  <script src="https://static.klaviyo.com/onsite/js/klaviyo.js"></script>
  <script src="https://static.hotjar.com/c/hotjar-1.js"></script>
  <script src="https://x.klarna.com/k.js"></script>
  <link rel="stylesheet" href="http://cdn.shopify.com/s/files/theme.css">
</head>
<body>
  <div id="shopify-section-hero" class="shopify-section">
    <h1>Sale</h1><h1>Shop</h1>
    <img src="https://cdn.shopify.com/s/files/banner.jpg">
    <p>Big savings this week.</p>
  </div>
</body>
</html>`;

const HEALTHY_PROBE: RuntimeProbe = {
  lcpMs: 2100,
  cls: 0.04,
  tbtMs: 120,
  navigation: { ttfbMs: 310, domContentLoadedMs: 1200, loadMs: 2300 },
  resources: { count: 32, transferSizeBytes: 1_200_000, thirdPartyCount: 3 },
  lcpElement: { tagName: "img", src: "https://cdn.shopify.com/s/files/hero.webp" },
};

const WEAK_PROBE: RuntimeProbe = {
  lcpMs: 4800,
  cls: 0.27,
  tbtMs: 780,
  resources: { count: 104, transferSizeBytes: 3_600_000 },
  navigation: { ttfbMs: 1200 },
};

const FIXED_TIME = Date.UTC(2026, 11, 29, 9, 30, 0);

export const sampleReport: AuditReport = auditHtml(HEALTHY_HTML, {
  url: "https://northwind.example/collections/all",
  probe: HEALTHY_PROBE,
  mode: "live",
  now: FIXED_TIME,
});

export const sampleReportWithAi: AuditReport = {
  ...sampleReport,
  aiReview: {
    provider: "ollama",
    model: "llama3.1:8b",
    text: "Northwind Goods scores 96/100 with full evidence confidence.\n\nTop priorities\n1. Add a consent-gated review widget only if social proof is needed; Klaviyo is already inside the tracker budget.\n2. Preload the hero WebP and re-test LCP on a throttled mobile profile after the next theme release.\n3. Keep the Product schema in sync with variant prices.\n\nExpected impact: maintaining these fundamentals protects both conversion rate and organic rankings as the catalog grows.",
    durationMs: 4200,
    generatedAt: new Date(FIXED_TIME + 60_000).toISOString(),
    promptVersion: "2026-12-ai-review-v1",
  },
};

export const weakReport: AuditReport = auditHtml(WEAK_HTML, {
  url: "https://weak-store.example/",
  probe: WEAK_PROBE,
  mode: "live",
  now: FIXED_TIME,
});

export const snapshotReport: AuditReport = auditHtml(HEALTHY_HTML, {
  url: "https://northwind.example/collections/all",
  mode: "snapshot",
  now: FIXED_TIME,
});
