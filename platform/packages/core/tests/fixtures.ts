import type { RuntimeProbe } from "../src/index";

export const GOOD_URL = "https://northwind.example/collections/all";

export const GOOD_PROBE: RuntimeProbe = {
  lcpMs: 2100,
  cls: 0.04,
  tbtMs: 120,
  longTaskCount: 2,
  longTaskMs: 170,
  inpMs: 80,
  navigation: { ttfbMs: 310, domContentLoadedMs: 1200, loadMs: 2300 },
  resources: { count: 32, transferSizeBytes: 1_200_000, thirdPartyCount: 3 },
  lcpElement: { tagName: "img", src: "https://cdn.shopify.com/s/files/1/hero.webp?v=1" },
};

export const GOOD_SHOPIFY_HTML = `<!doctype html>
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
  <meta property="og:type" content="website">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/favicon.ico">
  <link rel="preconnect" href="https://cdn.shopify.com" crossorigin>
  <link rel="stylesheet" href="https://cdn.shopify.com/s/files/1/0001/theme.css?v=1">
  <script>
    window.Shopify = window.Shopify || {};
    Shopify.theme = {"name":"Dawn","id":135871465569,"role":"main"};
    Shopify.routes = { root: "/" };
    Shopify.currency = { active: "USD" };
  </script>
  <script>
    Shopify.loadFeatures([{name: "consent-tracking-api", version: "0.1"}], function(error) { if (error) { throw error; } });
  </script>
  <script src="https://cdn.shopify.com/s/files/1/0001/theme.js?v=1" defer></script>
  <script src="https://static.klaviyo.com/onsite/js/klaviyo.js?company_id=demo" defer></script>
  <script type="application/ld+json">
    {"@context":"https://schema.org","@graph":[
      {"@type":"Organization","name":"Northwind Goods","url":"https://northwind.example"},
      {"@type":"Product","name":"Everyday Tote","brand":{"@type":"Brand","name":"Northwind"},"offers":{"@type":"Offer","price":"48.00","priceCurrency":"USD","availability":"https://schema.org/InStock"}}
    ]}
  </script>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to content</a>
  <div id="shopify-section-header" class="shopify-section">
    <header>
      <a href="/collections/all">Shop all</a>
      <a href="/collections/new">New arrivals</a>
      <a href="/products/everyday-tote">Everyday tote</a>
      <a href="https://northwind.example/pages/about">Our story</a>
    </header>
  </div>
  <main id="main-content">
    <h1>Everyday essentials, graded better</h1>
    <img src="https://cdn.shopify.com/s/files/1/hero.webp?v=1" width="1200" height="800" alt="Northwind seasonal collection" loading="eager" fetchpriority="high">
    <h2>Featured this week</h2>
    <img src="https://cdn.shopify.com/s/files/1/0001/products/tote.webp?v=1" width="600" height="600" alt="Everyday tote in forest green" loading="lazy">
    <a href="/pages/contact">Contact us</a>
    <a href="/collections/gifts">Gift ideas</a>
    <form action="/contact" method="post">
      <label for="newsletter-email">Email address</label>
      <input id="newsletter-email" type="email" name="email" autocomplete="email">
      <button type="submit">Subscribe</button>
    </form>
  </main>
  <footer>
    <a href="/policies/privacy-policy">Privacy policy</a>
    <a href="/policies/terms-of-service">Terms of service</a>
  </footer>
</body>
</html>`;

export const PROBLEM_URL = "https://weak-store.example/";

export const PROBLEM_PROBE: RuntimeProbe = {
  lcpMs: 5200,
  cls: 0.32,
  tbtMs: 900,
  resources: { count: 120, transferSizeBytes: 3_900_000 },
  navigation: { ttfbMs: 1400 },
};

export const PROBLEM_SHOPIFY_HTML = `<!doctype html>
<html>
<head>
  <meta name="robots" content="noindex">
  <script src="https://code.jquery.com/jquery.js"></script>
  <script src="https://connect.facebook.net/en_US/fbevents.js"></script>
  <script src="https://static.klaviyo.com/onsite/js/klaviyo.js"></script>
  <script src="https://x.klarna.com/k.js"></script>
  <script src="https://x.afterpay.com/a.js"></script>
  <script src="https://static.hotjar.com/c/hotjar-1.js"></script>
  <script src="https://analytics.tiktok.com/i18n/pixel/events.js"></script>
  <script src="https://www.clarity.ms/tag/demo"></script>
  <script src="https://cdn.shopify.com/s/files/theme.js"></script>
  <link rel="stylesheet" href="http://cdn.shopify.com/s/files/theme.css">
</head>
<body>
  <div id="shopify-section-hero" class="shopify-section">
    <h1>Sale</h1>
    <h1>Shop</h1>
    <img src="https://cdn.shopify.com/s/files/banner.jpg">
    <p>Big savings this week.</p>
  </div>
</body>
</html>`;

export const MINIMAL_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Plain content page for audit engine fallback tests</title>
  <meta name="description" content="A plain, non-Shopify page with a reasonable description that is long enough to pass the SEO length check cleanly.">
  <link rel="canonical" href="https://plain.example/page">
  <meta property="og:title" content="Plain page">
  <meta property="og:description" content="Plain page description">
  <meta property="og:image" content="https://plain.example/cover.jpg">
  <meta name="twitter:card" content="summary">
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Plain Co","url":"https://plain.example"}</script>
</head>
<body>
  <h1>Plain content page</h1>
  <a href="/one">One</a><a href="/two">Two</a><a href="/three">Three</a><a href="/four">Four</a><a href="/five">Five</a>
  <a href="/privacy">Privacy</a><a href="/terms">Terms</a>
</body>
</html>`;
