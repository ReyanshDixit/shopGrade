# ShopGrade browser extension

Manifest V3 extension for Chrome and Firefox that audits the active Shopify storefront with the shared `@shopgrade/core` engine (40 deterministic checks across performance, SEO, content & links, accessibility, Shopify hygiene and trust & privacy).

## Build

```bash
# from the platform/ directory
pnpm --filter @shopgrade/extension build
```

The build writes unpacked extensions and store-ready zips to `packages/extension/dist/`:

- `dist/chrome/` and `dist/shopgrade-chrome.zip`
- `dist/firefox/` and `dist/shopgrade-firefox.zip`

Each zip has `manifest.json`, the popup/report pages, the background and content scripts, and icons at the archive root, so it can be uploaded directly to the Chrome Web Store or Firefox Add-ons.

The build requires the system `zip` command (included on macOS and GitHub-hosted Ubuntu runners). Each target manifest is validated: MV3 is required and every referenced page, script and icon must exist before zipping.

## Load locally

- **Chrome / Edge**: open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `packages/extension/dist/chrome`.
- **Firefox**: open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `packages/extension/dist/firefox/manifest.json`.

## Test

```bash
pnpm --filter @shopgrade/extension test
```

Tests cover manifest permissions, local-first history storage (including legacy report import and the six check categories) and store zip packaging.
