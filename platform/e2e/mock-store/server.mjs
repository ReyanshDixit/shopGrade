import { createServer } from "node:http";

const PORT = Number.parseInt(process.env.MOCK_STORE_PORT ?? "4317", 10);
const HOST = process.env.MOCK_STORE_HOST ?? "127.0.0.1";

const HEALTHY_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Mock Shopify Store | Everyday essentials, graded better</title>
  <meta name="description" content="Shop verified everyday essentials at Mock Shopify Store with honest prices, live stock counts and free delivery over $75.">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="http://127.0.0.1:4317/collections/all">
  <meta property="og:title" content="Mock Shopify Store">
  <meta property="og:description" content="Everyday essentials, graded better.">
  <meta property="og:image" content="https://cdn.shopify.com/s/files/og-cover.jpg">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preconnect" href="https://cdn.shopify.com">
  <link rel="stylesheet" href="https://cdn.shopify.com/s/files/1/0001/theme.css">
  <script>Shopify.theme = {"name":"Dawn","id":135871465569,"role":"main"}; Shopify.routes = {root:"/"}; Shopify.loadFeatures([{name:"consent-tracking-api",version:"0.1"}], function(){});</script>
  <script src="https://cdn.shopify.com/s/files/1/0001/theme.js" defer></script>
  <script src="https://static.klaviyo.com/onsite/js/klaviyo.js" defer></script>
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Mock Shopify Store","url":"http://127.0.0.1:4317"},{"@type":"Product","name":"Everyday Tote","brand":{"@type":"Brand","name":"Northwind"},"offers":{"@type":"Offer","price":"48.00","priceCurrency":"USD","availability":"https://schema.org/InStock"}}]}</script>
</head>
<body>
  <div id="shopify-section-header" class="shopify-section"><a href="/collections/all">Shop all</a><a href="/collections/new">New arrivals</a><a href="/products/everyday-tote">Everyday tote</a><a href="/pages/about">Our story</a></div>
  <main>
    <h1>Everyday essentials, graded better</h1>
    <img src="https://cdn.shopify.com/s/files/hero.webp" width="1200" height="800" alt="Seasonal collection" loading="eager">
    <img src="https://cdn.shopify.com/s/files/tote.webp" width="600" height="600" alt="Everyday tote in forest green" loading="lazy">
    <a href="/pages/contact">Contact us</a><a href="/collections/gifts">Gift ideas</a>
  </main>
  <footer><a href="/policies/privacy-policy">Privacy policy</a><a href="/policies/terms-of-service">Terms of service</a></footer>
</body>
</html>`;

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://${HOST}:${PORT}`);
  if (url.pathname === "/health") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ ok: true, service: "shopgrade-mock-store" }));
    return;
  }
  if (url.pathname === "/favicon.ico") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { allow: "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }
  if (url.pathname === "/" || url.pathname === "/collections/all" || url.pathname.startsWith("/products/")) {
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "cache-control": "no-store",
    });
    response.end(HEALTHY_HTML);
    return;
  }
  response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  response.end("Not found");
});

server.listen(PORT, HOST, () => {
  process.stdout.write(`ShopGrade mock storefront listening on http://${HOST}:${PORT}\n`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
