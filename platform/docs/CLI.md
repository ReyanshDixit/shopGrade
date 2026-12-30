# CLI reference

The `shopgrade` CLI runs the same audit engine as the web app and extension against a live URL, a saved HTML file or stdin. It is designed for terminals, scripts and CI gates.

## Installation and build

```bash
pnpm install
pnpm --filter shopgrade build
node packages/cli/dist/cli.js --help
```

The package bin is `shopgrade` (`packages/cli/dist/cli.js`) and requires Node.js 20.18 or newer. The examples below use `shopgrade`; substitute `node packages/cli/dist/cli.js` when running from a checkout without a linked bin.

## Usage

```text
shopgrade audit <url | file.html | -> [options]
shopgrade audit https://store.example --markdown -o report.md
shopgrade audit snapshot.html --json --min-score 80
shopgrade audit - < snapshot.html
```

### Commands

| Command | Description |
| --- | --- |
| `audit <target>` | Audit an `http(s)` URL, a local HTML file, or `-` to read HTML from stdin (5 MB limit). |
| `help`, `--help`, `-h` | Print help. |
| `version`, `--version`, `-v` | Print the CLI version. |

### Output options

| Flag | Description |
| --- | --- |
| `--json` | Print the full `AuditReport` as JSON. |
| `--markdown`, `--md` | Print a Markdown report for PR comments, tickets or docs. |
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
| `--min-score <0-100>` | Fail when the overall score is below this value. |
| `--max-skip-ratio <0-1>` | Fail when the share of skipped check weight (`1 - confidence`) exceeds this value. |
| `--fail-on <impact>` | Fail when any check with this impact or higher fails: `critical`, `high`, `medium`, `low`. |

When a gate fails the audit still completes and the report is still printed or written; the process exits with code 2 so CI can block the merge.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Audit completed and all configured gates passed. |
| 1 | Usage, network, fetch or parsing error; no report produced. |
| 2 | Audit completed but a gate failed. |

## Examples

Human summary:

```bash
shopgrade audit https://store.example
```

Save JSON and fail CI on any high-impact failure or score below 75:

```bash
shopgrade audit https://store.example --json -o shopgrade-report.json --min-score 75 --fail-on high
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

- Only the target URL is requested. When `--proxy` is used, the URL is sent to that backend and the backend fetches it.
- URLs stored in reports have credentials, query strings and fragments removed.
- JSON and Markdown reports contain no raw HTML or page copy.
- Direct fetches use a fixed ShopGrade user agent and do not execute page JavaScript, so runtime metrics such as LCP, CLS and TBT are skipped and reflected in `confidence`.
