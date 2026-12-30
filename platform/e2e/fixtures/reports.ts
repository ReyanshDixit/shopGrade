export const WEAK_SNAPSHOT_HTML = `<!doctype html>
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

export const WEAK_SNAPSHOT_MARKER = "Big savings this week.";

export const CONSENT_ACCEPTED = JSON.stringify({
  analytics: true,
  decidedAt: "2026-12-29T09:00:00.000Z",
  version: 1,
});

export const UUID_LIKE_WORKSPACE = /^ws_[A-Za-z0-9]+$/;
