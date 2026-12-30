import type { CheckImpact } from "@shopgrade/core";

export type OutputFormat = "human" | "json" | "markdown";

export interface AuditCommandOptions {
  command: "audit";
  target: string;
  format: OutputFormat;
  outputPath: string | null;
  minScore: number | null;
  maxConfidenceDrop: number | null;
  failOn: CheckImpact | null;
  timeoutMs: number;
  proxyUrl: string | null;
  color: boolean;
}

export interface HelpCommand {
  command: "help";
}

export interface VersionCommand {
  command: "version";
}

export type ParsedCommand = AuditCommandOptions | HelpCommand | VersionCommand;

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

const IMPACTS: readonly CheckImpact[] = ["critical", "high", "medium", "low"];

function parseScore(raw: string, flag: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new CliUsageError(`${flag} must be a number between 0 and 100.`);
  }
  return value;
}

function parseConfidenceDrop(raw: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new CliUsageError("--max-skip-ratio must be a number between 0 and 1 (for example 0.25 allows 25% skipped weight).");
  }
  return value;
}

function nextValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new CliUsageError(`${flag} requires a value.`);
  }
  return value;
}

export function parseArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
  colorDefault: boolean = Boolean(process.stdout.isTTY),
): ParsedCommand {
  const args = [...argv];
  if (args.includes("--help") || args.includes("-h")) return { command: "help" };
  if (args[0] === "help") return { command: "help" };
  if (args.includes("--version") || args.includes("-v") || args[0] === "version") return { command: "version" };

  if (args[0] !== "audit") {
    throw new CliUsageError(
      args.length === 0 ? "Missing command. Try: shopgrade audit <url|file>" : `Unknown command "${args[0]}". Only "audit" is supported.`,
    );
  }
  args.shift();

  let target: string | null = null;
  let format: OutputFormat | null = null;
  let outputPath: string | null = null;
  let minScore: number | null = null;
  let maxConfidenceDrop: number | null = null;
  let failOn: CheckImpact | null = null;
  let timeoutMs = 15_000;
  let proxyUrl: string | null = env.SHOPGRADE_PROXY_URL?.trim().replace(/\/+$/, "") || null;
  let color = colorDefault && !env.NO_COLOR;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    switch (arg) {
      case "--json":
        format = "json";
        break;
      case "--markdown":
      case "--md":
        format = "markdown";
        break;
      case "--output":
      case "-o":
        outputPath = nextValue(args, index, arg);
        index += 1;
        break;
      case "--min-score":
        minScore = parseScore(nextValue(args, index, arg), arg);
        index += 1;
        break;
      case "--max-skip-ratio":
        maxConfidenceDrop = parseConfidenceDrop(nextValue(args, index, arg));
        index += 1;
        break;
      case "--fail-on": {
        const value = nextValue(args, index, arg).toLowerCase();
        if (!IMPACTS.includes(value as CheckImpact)) {
          throw new CliUsageError("--fail-on must be one of: critical, high, medium, low.");
        }
        failOn = value as CheckImpact;
        index += 1;
        break;
      }
      case "--timeout": {
        const value = nextValue(args, index, arg);
        const seconds = Number(value);
        if (!Number.isFinite(seconds) || seconds < 1 || seconds > 120) {
          throw new CliUsageError("--timeout must be between 1 and 120 seconds.");
        }
        timeoutMs = Math.round(seconds * 1000);
        index += 1;
        break;
      }
      case "--proxy": {
        const value = nextValue(args, index, arg);
        let parsed: URL;
        try {
          parsed = new URL(value);
        } catch {
          throw new CliUsageError("--proxy must be a valid http(s) backend URL, for example https://api.shopgrade.dev.");
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          throw new CliUsageError("--proxy must use http:// or https://.");
        }
        proxyUrl = parsed.href.replace(/\/+$/, "");
        index += 1;
        break;
      }
      case "--no-color":
        color = false;
        break;
      case "--":
        break;
      default:
        if (arg.startsWith("-") && arg !== "-") throw new CliUsageError(`Unknown option "${arg}".`);
        if (target !== null) throw new CliUsageError(`Unexpected extra argument "${arg}". Pass one URL, file path or "-" for stdin.`);
        target = arg;
    }
  }

  if (target === null) {
    throw new CliUsageError("Missing audit target. Example: shopgrade audit https://store.example");
  }
  return {
    command: "audit",
    target,
    format: format ?? "human",
    outputPath,
    minScore,
    maxConfidenceDrop,
    failOn,
    timeoutMs,
    proxyUrl,
    color,
  };
}

export const HELP_TEXT = `ShopGrade CLI - audit Shopify storefronts from the terminal

Usage
  shopgrade audit <url | file.html | -> [options]
  shopgrade audit https://store.example --markdown -o report.md
  shopgrade audit snapshot.html --json --min-score 80

Commands
  audit <target>       Audit a live URL (http/https), a saved HTML file, or "-" to read HTML from stdin.
  help                 Show this help.
  version              Print the CLI version.

Output options
  --json               Print the full AuditReport as JSON.
  --markdown, --md     Print a Markdown report (for PR comments, tickets or docs).
  -o, --output <file>  Write the output to a file instead of stdout.
  --no-color           Disable ANSI colors in the human summary.

Fetch options
  --proxy <url>        Fetch the page through a self-hosted ShopGrade backend (/api/fetch-store)
                       instead of directly. Also reads SHOPGRADE_PROXY_URL.
  --timeout <seconds>  Network timeout for direct fetches (1-120, default 15).

CI gate options (exit code 2 when the audit completes but a gate fails)
  --min-score <0-100>       Fail when the overall score is below this value.
  --max-skip-ratio <0-1>    Fail when the share of skipped check weight (1 - confidence) exceeds this.
  --fail-on <impact>        Fail when any check with this impact or higher fails
                            (critical | high | medium | low).

Exit codes
  0  Audit completed and all configured gates passed.
  1  Usage, network or parsing error (no report produced).
  2  Audit completed but a gate failed.

Privacy
  Only the target URL is requested. URLs stored in reports have query strings and fragments removed.
  JSON and Markdown reports contain no raw HTML or page copy.
`;
