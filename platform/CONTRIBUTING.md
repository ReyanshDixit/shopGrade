# Contributing to ShopGrade

Thanks for helping improve ShopGrade. The project is a pnpm + Turborepo monorepo written in strict TypeScript.

## Setup

```bash
corepack enable
pnpm install
cp .env.example .env
```

Use Node.js 20.18 or newer. pnpm 12.3.4 is pinned through `packageManager`.

## Before opening a pull request

Run the same checks as CI:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm build:storybook
pnpm e2e
```

`pnpm e2e` expects `pnpm build` to have run because Playwright starts `packages/backend/dist/server.js` and the built web preview.

## Ground rules

- Keep the brand name written as `ShopGrade` in user-facing copy.
- Keep the engine deterministic. Checks should produce the same result for the same snapshot and probe input; time or randomness belongs in IDs or timestamps only.
- Never lower scores because data is missing. Return a `skip` with `score: null` so confidence reflects coverage.
- Preserve the privacy baseline: redact URLs before storage, sharing or AI review; do not add shopper PII to reports, logs or analytics labels; keep analytics and AI review consent-gated.
- Keep the URL proxy guard intact. New fetch paths must reject non-http(s) schemes, credentials, private and loopback addresses (including DNS resolutions), non-standard ports and unsafe redirects.
- Do not enable `ALLOW_PRIVATE_PROXY` by default or in any public deployment template.
- Follow the UI palette and type rules in `packages/ui/src/styles.css`: ivory, forest, moss and lime; borderless controls; 28px card radius when it fits; no italic text; visible focus rings; responsive layouts down to 360px.
- Add tests for behaviour changes. Backend tests live in `packages/backend/tests`, engine tests in `packages/core/tests`, and browser flows in `e2e/tests`.

## Commit style

Small, focused commits with a short headline in the imperative mood (for example `Add share link expiry tests`). Avoid vague labels like "phase one" or "step two".
