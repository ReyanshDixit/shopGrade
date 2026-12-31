# CLI reference

The `shopgrade` CLI runs the same 40-check audit engine as the web app and extension against a live URL, a saved HTML file or stdin. It supports single-page audits, bounded same-origin crawls, report-to-report comparisons, terminal/CI-friendly human, JSON, Markdown, SARIF 2.1.0 and JUnit XML output, and composable exit-code gates for CI.

## Installation and build

```bash
pnpm install
pnpm --filter @shopgrade/core build
pnpm --filter shopgrade build
node packages/cli/dist/cli.js --help
```

The package bin is `shopgrade` (`packages/cli/dist/cli.js`) and requires Node.js 20.18 or newer. The examples below use `shopgrade`; substitute `node packages/cli/dist/cli.js` when running from a checkout without a linked bin.

## Usage

```text
shopgrade audit <url | file.html | -> [options]
shopgrade crawl <url> [options]
shopgrade compare <before.json> <after.json> [options]
shopgrade audit https://store.example --markdown -o report.md
shopgrade audit https://store.example --sarif -o shopgrade.sarif
shopgrade audit snapshot.html --junit -o shopgrade-junit.xml
shopgrade audit - < snapshot.html
```

### Commands

| Command | Description |
| --- | --- |
| `audit <target>` | Audit an `http(s)` URL, a local HTML file, or `-` to read HTML from stdin (5 MB limit). |
| `crawl <url>` | Discover same-origin links and `sitemap.xml` URLs from the start page, audit up to `--max-pages` pages to `--depth`, and aggregate results. Sitemap URLs are treated as depth 1. Individual fetch failures are recorded and skipped; exits 1 only when no page could be audited. |
| `compare <before.json> <after.json>` | Diff two saved audit JSON reports (`shopgrade audit ... --json -o report.json`) by overall score, category scores and per-check status. |
| `help`, `--help`, `-h` | Print help. |
| `version`, `--version`, `-v` | Print the CLI version. |

### Output options

| Flag | Description |
| --- | --- |
| `--json` | Print the full `AuditReport`, crawl result or comparison diff as JSON. |
| `--markdown`, `--md` | Print a Markdown report for PR comments, tickets or docs (audit, crawl or comparison). |
| `--format <format>` | Explicit format: `human`, `json`, `markdown`, `sarif` or `junit` (`compare` supports `human`, `json` and `markdown`). |
| `--sarif` | Shorthand for `--format sarif` — SARIF 2.1.0 for GitHub code scanning and SARIF viewers. |
| `--junit` | Shorthand for `--format junit` — JUnit XML for CI test reports. |
| `-o`, `--output <file>` | Write output to a file instead of stdout. |
| `--no-color` | Disable ANSI colors in the human summary. `NO_COLOR` is also respected. |

Default output is a human summary: overall score and grade, confidence, mode, pass/warn/fail/skip counts, category scores and the top actionable fixes.

### Fetch options

| Flag | Description |
| --- | --- |
| `--proxy <url>` | Fetch through a self-hosted ShopGrade backend (`/api/fetch-store`) instead of directly. Also read from `SHOPGRADE_PROXY_URL`. |
| `--timeout <seconds>` | Network timeout for direct fetches, 1–120 (default 15). |

### CI gates

| Flag | Description |
| --- | --- |
| `--min-score <0-100>` | Fail when the overall score (crawl: average score) is below this value. |
| `--max-skip-ratio <0-1>` | Fail when the share of skipped check weight (`1 - confidence`) exceeds this value. |
| `--fail-on <impact>` | Fail when any check with this impact or higher fails: `critical`, `high`, `medium`, `low`. For crawls, any audited page counts. |
| `--fail-on-regression` | `compare` only: exit 2 when the overall score, a category score or a check status regresses. |
| `--min-score <0-100>` | `compare` only: exit 2 when the after report's overall score is below this value. |

When a gate fails the audit, crawl or comparison still completes and the report is still printed or written; the process exits with code 2 so CI can block the merge.

### Crawl options

| Flag | Description |
| --- | --- |
| `--max-pages <n>` | Maximum pages to audit, 1–200 (default 10). |
| `--depth <n>` | Maximum same-origin link depth from the start URL, 0–10 (default 2). |

Crawl JSON includes `startUrl`, `crawledAt`, `pageCount`, `failedCount`, `averageScore`, `grade`, `confidence`, averaged `categories`, aggregate `summary`, each page's full `report`, and `failed: [{ url, error }]`. Markdown output lists audited pages, category averages and failed pages. SARIF and JUnit output aggregate every page's checks, with page URLs as SARIF locations and JUnit testcase prefixes.

### Compare output

Compare JSON contains `before`/`after` metadata, `overall` delta and direction (`improved`, `regressed` or `unchanged`), six `categories` deltas, and `checks` grouped into `improved`, `regressed`, `added`, `removed` and `unchanged`. Checks transitioning to or from `skip` count as unchanged. Human and Markdown output show score/category tables plus improved and regressed check lists. The same comparator is exported from `@shopgrade/core` (`compareReports`) and used by the web app's `/compare` page.

## SARIF and JUnit

- **SARIF 2.1.0**: one rule per check (with category, impact and weight properties). Failed checks become `error` results and warnings become `warning` results; passed and skipped checks are rules only. Messages include the summary, recommendation and up to three evidence items. Locations point at the audited URL (or `snapshot.html` for local snapshots).
- **JUnit XML**: one `<testsuite>` per audited page and one `<testcase>` per check. Failed checks emit `<failure>` with the impact as `type`, skipped checks emit `<skipped>`, and warnings emit `<system-out>` without failing the suite. Summary, recommendation and evidence are included with XML-safe escaping.

## GitHub Action

A composite action is available at `.github/actions/shopgrade-audit/action.yml`. It builds (or runs a published, `cli-version`-pinned) CLI, executes `audit` or `crawl`, uploads the report artifact and fails the job when CI gates fail or the CLI errors.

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

Inputs: `target`, `command` (`audit` or `crawl`), `format` (`human`, `json`, `markdown`, `sarif`, `junit`), `output`, `min-score`, `max-skip-ratio`, `fail-on`, `max-pages`, `depth`, `proxy-url`, `timeout`, `upload-artifact`, `artifact-name`, `artifact-retention-days` and `cli-version`. Outputs: `exit-code` and `report-path`. Use `report-path` with `github/codeql-action/upload-sarif` for code scanning, or `format: junit` with your CI test reporter. If the action runs in a repository where the monorepo is not at `.github/actions/...`, run it after `pnpm install` and `pnpm --filter shopgrade build`; the action reuses an existing `packages/cli/dist/cli.js` when present.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Command completed and all configured gates passed. |
| 1 | Usage, network, file or parsing error; no report produced. |
| 2 | Command completed but a CI gate or regression check failed. |

## Examples

Human summary:

```bash
shopgrade audit https://store.example
```

Save JSON and fail CI on any high-impact failure or score below 75:

```bash
shopgrade audit https://store.example --json -o shopgrade-report.json --min-score 75 --fail-on high
```

Crawl the first 20 pages, write SARIF for code scanning and fail the build on regressions below 80:

```bash
shopgrade crawl https://store.example --max-pages 20 --depth 2 --sarif -o shopgrade.sarif --min-score 80
```

Compare a before/after audit JSON pair and fail on any regression:

```bash
shopgrade compare before.json after.json --fail-on-regression --markdown
```

Markdown for a pull request comment using a self-hosted proxy:

```bash
shopgrade audit https://store.example --markdown --proxy https://audit-api.example.com -o report.md
```

Audit a rendered DOM snapshot from another tool:

```bash
curl -s https://store.example | shopgrade audit - --json
```

## Privacy

- Only target URLs (and `sitemap.xml` for crawls) are requested. When `--proxy` is used, URLs are sent to that backend and the backend fetches them.
- URLs stored in reports have credentials, query strings and fragments removed.
- JSON, Markdown, SARIF and JUnit reports contain no raw HTML or page copy.
- Direct fetches use a fixed ShopGrade user agent and do not execute page JavaScript, so runtime metrics such as LCP, CLS and TBT are skipped and reflected in `confidence`.
