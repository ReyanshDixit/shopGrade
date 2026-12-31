import { auditHtml, type AuditReport, type RuntimeProbe } from "@shopgrade/core";

export const SAMPLE_URL = "https://northwind.example/collections/all";
export const SAMPLE_STOREFRONT_NAME = "Northwind Goods";

export const SAMPLE_HTML = `<!doctype html>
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
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Northwind Goods everyday essentials">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preconnect" href="https://cdn.shopify.com">
  <link rel="stylesheet" href="https://cdn.shopify.com/s/files/1/0001/theme.css">
  <script>Shopify.theme = {"name":"Dawn","id":135871465569,"role":"main"}; Shopify.routes = {root:"/"}; Shopify.loadFeatures([{name:"consent-tracking-api",version:"0.1"}], function(){});</script>
  <script src="https://cdn.shopify.com/s/files/1/0001/theme.js" defer></script>
  <script src="https://static.klaviyo.com/onsite/js/klaviyo.js" defer></script>
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Northwind Goods","url":"https://northwind.example"},{"@type":"Product","name":"Everyday Tote","brand":{"@type":"Brand","name":"Northwind"},"offers":{"@type":"Offer","price":"48.00","priceCurrency":"USD","availability":"https://schema.org/InStock"}}]}</script>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to content</a>
  <div id="shopify-section-header" class="shopify-section"><a href="/collections/all">Shop all</a><a href="/collections/new">New arrivals</a><a href="/products/everyday-tote">Everyday tote</a><a href="/pages/about">Our story</a></div>
  <main id="main-content">
    <h1>Everyday essentials, graded better</h1>
    <img src="https://cdn.shopify.com/s/files/hero.webp" width="1200" height="800" alt="Northwind seasonal collection" loading="eager">
    <h2>Featured this week</h2>
    <img src="https://cdn.shopify.com/s/files/tote.webp" width="600" height="600" alt="Everyday tote in forest green" loading="lazy">
    <a href="/pages/contact">Contact us</a><a href="/collections/gifts">Gift ideas</a>
    <form action="/contact" method="post">
      <label for="newsletter-email">Email address</label>
      <input id="newsletter-email" type="email" name="email" autocomplete="email">
      <button type="submit">Subscribe</button>
    </form>
  </main>
  <footer><a href="/policies/privacy-policy">Privacy policy</a><a href="/policies/terms-of-service">Terms of service</a></footer>
</body>
</html>`;

export const SAMPLE_PROBE: RuntimeProbe = {
  lcpMs: 2100,
  cls: 0.04,
  tbtMs: 120,
  navigation: { ttfbMs: 310, domContentLoadedMs: 1200, loadMs: 2300 },
  resources: { count: 32, transferSizeBytes: 1_200_000, thirdPartyCount: 3 },
  lcpElement: { tagName: "img", src: "https://cdn.shopify.com/s/files/hero.webp" },
};

export function buildSampleReport(now: number = Date.now(), id?: string): AuditReport {
  return auditHtml(SAMPLE_HTML, {
    url: SAMPLE_URL,
    probe: SAMPLE_PROBE,
    mode: "web",
    now,
    id,
  });
}

export const SAMPLE_REPORT = buildSampleReport(Date.UTC(2026, 11, 29, 9, 30, 0), "aud_sample_northwind");
