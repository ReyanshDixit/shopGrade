# ShopGrade CLI

Audit Shopify storefronts from the terminal with the same 28-check engine used by the ShopGrade web app and browser extension.

```bash
# from the monorepo root
pnpm --filter shopgrade build
node packages/cli/dist/cli.js audit https://store.example
node packages/cli/dist/cli.js audit https://store.example --markdown -o report.md
node packages/cli/dist/cli.js audit snapshot.html --json --min-score 80 --fail-on high
```

The package bin is `shopgrade` (`dist/cli.js`), so after linking or publishing the package the same commands work as `shopgrade audit ...`.

## Commands

- `shopgrade audit <url | file.html | -> [options]` audits a live URL, a saved HTML file or HTML from stdin (5 MB limit).
- `shopgrade help` prints usage.
- `shopgrade version` prints the CLI version.

## Options

| Flag | Description |
| --- | --- |
| `--json` | Full `AuditReport` JSON. |
| `--markdown`, `--md` | Markdown report. |
| `-o`, `--output <file>` | Write to a file instead of stdout. |
| `--no-color` | Disable ANSI colors (`NO_COLOR` is respected too). |
| `--proxy <url>` | Fetch through a self-hosted ShopGrade backend `/api/fetch-store` (also `SHOPGRADE_PROXY_URL`). |
| `--timeout <seconds>` | Network timeout for direct fetches, 1–120 (default 15). |
| `--min-score <0-100>` | CI gate: fail when the overall score is lower. |
| `--max-skip-ratio <0-1>` | CI gate: fail when skipped check weight exceeds this share. |
| `--fail-on <critical\|high\|medium\|low>` | CI gate: fail when any check at this impact or higher fails. |

## Exit codes

- `0` — audit completed and gates passed.
- `1` — usage, network or parsing error.
- `2` — audit completed but a CI gate failed.

Reports redact credentials, query strings and fragments from URLs and never include raw HTML or page copy. See the repository `docs/CLI.md` for examples and the full reference.
