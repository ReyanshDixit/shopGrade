# ShopGrade CLI

Audit Shopify storefronts from the terminal with the same 40-check engine used by the ShopGrade web app and browser extension. Checks are grouped into six weighted categories: performance (25%), SEO (20%), content & links (15%), accessibility (15%), Shopify hygiene (15%) and trust & privacy (10%). The engine is deterministic and makes no network calls beyond fetching the target pages and optional `sitemap.xml` for crawls.

```bash
# from the platform/ directory
pnpm --filter @shopgrade/core build
pnpm --filter shopgrade build
node packages/cli/dist/cli.js audit https://store.example
node packages/cli/dist/cli.js audit https://store.example --markdown -o report.md
node packages/cli/dist/cli.js audit snapshot.html --json --min-score 80 --fail-on high
node packages/cli/dist/cli.js crawl https://store.example --max-pages 20 --depth 2 --format sarif -o shopgrade.sarif
node packages/cli/dist/cli.js compare before.json after.json --fail-on-regression
```

The package bin is `shopgrade` (`dist/cli.js`), so after linking or publishing the package the same commands work as `shopgrade audit ...`.

## Commands

- `shopgrade audit <url | file.html | -> [options]` audits a live URL, a saved HTML file or HTML from stdin (5 MB limit).
- `shopgrade crawl <url> [options]` discovers same-origin links and `sitemap.xml` URLs from the start page, audits up to `--max-pages` pages to `--depth`, and aggregates the results. Sitemap URLs are treated as depth 1. Individual page fetch failures are recorded and skipped; the crawl only exits 1 when no page could be audited.
- `shopgrade compare <before.json> <after.json> [options]` diffs two saved audit JSON reports (`shopgrade audit ... --json -o report.json`) by overall score, category scores and per-check status.
- `shopgrade help` prints usage.
- `shopgrade version` prints the CLI version.

## Options

| Flag | Description |
| --- | --- |
| `--json` | Full `AuditReport` / crawl result / comparison diff JSON. |
| `--markdown`, `--md` | Markdown report (audit, crawl or comparison). |
| `--format <format>` | Explicit format: `human`, `json`, `markdown`, `sarif` or `junit` (`compare` supports `human`, `json` and `markdown`). |
| `--sarif` | Shorthand for `--format sarif` — SARIF 2.1.0 for GitHub code scanning and SARIF viewers. |
| `--junit` | Shorthand for `--format junit` — JUnit XML for CI test reports. |
| `-o`, `--output <file>` | Write to a file instead of stdout. |
| `--no-color` | Disable ANSI colors (`NO_COLOR` is respected too). |
| `--proxy <url>` | Fetch through a self-hosted ShopGrade backend `/api/fetch-store` (also `SHOPGRADE_PROXY_URL`). |
| `--timeout <seconds>` | Network timeout for direct fetches, 1–120 (default 15). |
| `--min-score <0-100>` | CI gate: fail when the overall score (crawl: average score) is lower. |
| `--max-skip-ratio <0-1>` | CI gate: fail when skipped check weight (`1 - confidence`) exceeds this share. |
| `--fail-on <critical\|high\|medium\|low>` | CI gate: fail when any check at this impact or higher fails (for crawl, any page counts). |
| `--max-pages <n>` | Crawl only: maximum pages to audit, 1–200 (default 10). |
| `--depth <n>` | Crawl only: maximum same-origin link depth from the start URL, 0–10 (default 2). |
| `--fail-on-regression` | Compare only: exit 2 when the overall score, a category score or a check status regresses. |
| `--min-score <0-100>` | Compare only: exit 2 when the after report's overall score is below this value. |

### Crawl output

Crawl JSON includes `startUrl`, `crawledAt`, `pageCount`, `failedCount`, `averageScore`, `grade`, `confidence`, averaged `categories`, aggregate `summary`, each page's full `report`, and `failed: [{ url, error }]`. Markdown output lists audited pages, category averages and failed pages. SARIF and JUnit output aggregate every page's checks, with page URLs as SARIF locations and JUnit testcase prefixes.

### Compare output

Compare JSON contains `before`/`after` metadata, `overall` delta and direction (`improved`, `regressed` or `unchanged`), six `categories` deltas, and `checks` grouped into `improved`, `regressed`, `added`, `removed` and `unchanged`. Checks transitioning to or from `skip` count as unchanged. Human and Markdown output show score/category tables plus improved and regressed check lists.

## SARIF and JUnit

- **SARIF 2.1.0**: one rule per check (with category, impact and weight properties). Failed checks become `error` results, warnings become `warning` results; passed/skipped checks are rules only. Messages include the summary, recommendation and up to three evidence items. Locations point at the audited URL (or `snapshot.html` for local snapshots).
- **JUnit XML**: one `<testsuite>` per audited page and one `<testcase>` per check. Failed checks emit `<failure>` with the impact as `type`, skipped checks emit `<skipped>`, and warnings emit `<system-out>` without failing the suite. Summary, recommendation and evidence are included with XML-safe escaping.

## GitHub Action

A composite action is available at `.github/actions/shopgrade-audit/action.yml`. It builds (or runs a published) CLI, executes `audit` or `crawl`, uploads the report artifact and fails the job when CI gates fail or the CLI errors.

```yaml
- uses: actions/checkout@v4
- uses: ./.github/actions/shopgrade-audit
  with:
    target: https://store.example
    command: crawl
    format: sarif
    max-pages: "20"
    depth: "2"
    min-score: "80"
    fail-on: high
    upload-artifact: "true"
    artifact-name: shopgrade-sarif
```

Use the `report-path` output with `github/codeql-action/upload-sarif` for code scanning, and `format: junit` with your CI test reporter for JUnit. For local development without installing the monorepo, pass `cli-version` to run a published `shopgrade` package with `npx`. If the action runs in a repository where the monorepo is not at `.github/actions/...`, run it after `pnpm install` and `pnpm --filter shopgrade build`; the action reuses an existing `packages/cli/dist/cli.js` when present.

## Exit codes

- `0` — command completed and gates passed.
- `1` — usage, network, file or parsing error (no report produced).
- `2` — command completed but a CI gate or regression check failed.

Reports redact credentials, query strings and fragments from URLs and never include raw HTML or page copy. Only target URLs (and `sitemap.xml` for crawls) are requested.

## Tests

```bash
pnpm --filter shopgrade test
```

Coverage includes argument parsing, live/proxy fetching, CI gates, SARIF/JUnit rendering and XML escaping, crawl discovery/depth/partial failures, and compare diffs/regression gates.
