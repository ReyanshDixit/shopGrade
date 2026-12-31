import type { CheckImpact } from "@shopgrade/core";

export type OutputFormat = "human" | "json" | "markdown" | "sarif" | "junit";
export type CompareFormat = "human" | "json" | "markdown";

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

export interface CrawlCommandOptions {
  command: "crawl";
  target: string;
  format: OutputFormat;
  outputPath: string | null;
  maxPages: number;
  maxDepth: number;
  minScore: number | null;
  maxConfidenceDrop: number | null;
  failOn: CheckImpact | null;
  timeoutMs: number;
  proxyUrl: string | null;
  color: boolean;
}

export interface CompareCommandOptions {
  command: "compare";
  before: string;
  after: string;
  format: CompareFormat;
  outputPath: string | null;
  failOnRegression: boolean;
  minScore: number | null;
  color: boolean;
}

export interface HelpCommand {
  command: "help";
}

export interface VersionCommand {
  command: "version";
}

export type ParsedCommand = AuditCommandOptions | CrawlCommandOptions | CompareCommandOptions | HelpCommand | VersionCommand;

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

const IMPACTS: readonly CheckImpact[] = ["critical", "high", "medium", "low"];
const FORMATS: readonly OutputFormat[] = ["human", "json", "markdown", "sarif", "junit"];
const COMPARE_FORMATS: readonly CompareFormat[] = ["human", "json", "markdown"];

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

function parseBoundedInt(raw: string, flag: string, min: number, max: number): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new CliUsageError(`${flag} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function parseFormat(raw: string, allowed: readonly string[], flag: string): string {
  const value = raw.toLowerCase();
  if (value === "md" && allowed.includes("markdown")) return "markdown";
  if (!allowed.includes(value)) {
    throw new CliUsageError(`${flag} must be one of: ${allowed.join(", ")}.`);
  }
  return value;
}

function parseImpact(raw: string): CheckImpact {
  const value = raw.toLowerCase();
  if (!IMPACTS.includes(value as CheckImpact)) {
    throw new CliUsageError("--fail-on must be one of: critical, high, medium, low.");
  }
  return value as CheckImpact;
}

function parseProxy(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new CliUsageError("--proxy must be a valid http(s) backend URL, for example https://api.shopgrade.dev.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new CliUsageError("--proxy must use http:// or https://.");
  }
  return parsed.href.replace(/\/+$/, "");
}

function parseTimeout(raw: string): number {
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 120) {
    throw new CliUsageError("--timeout must be between 1 and 120 seconds.");
  }
  return Math.round(seconds * 1000);
}

function nextValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new CliUsageError(`${flag} requires a value.`);
  }
  return value;
}

interface SharedFetchGateState {
  format: OutputFormat | null;
  outputPath: string | null;
  minScore: number | null;
  maxConfidenceDrop: number | null;
  failOn: CheckImpact | null;
  timeoutMs: number;
  proxyUrl: string | null;
  color: boolean;
}

/**
 * Consumes an option shared by `audit` and `crawl`. Returns true when the flag
 * was recognised so callers can keep command-specific flags separate.
 */
function consumeSharedOption(
  argv: readonly string[],
  index: number,
  flag: string,
  state: SharedFetchGateState,
): boolean {
  switch (flag) {
    case "--json":
      state.format = "json";
      return true;
    case "--markdown":
    case "--md":
      state.format = "markdown";
      return true;
    case "--format":
      state.format = parseFormat(nextValue(argv, index, flag), FORMATS, flag) as OutputFormat;
      return true;
    case "--sarif":
      state.format = "sarif";
      return true;
    case "--junit":
      state.format = "junit";
      return true;
    case "--output":
    case "-o":
      state.outputPath = nextValue(argv, index, flag);
      return true;
    case "--min-score":
      state.minScore = parseScore(nextValue(argv, index, flag), flag);
      return true;
    case "--max-skip-ratio":
      state.maxConfidenceDrop = parseConfidenceDrop(nextValue(argv, index, flag));
      return true;
    case "--fail-on":
      state.failOn = parseImpact(nextValue(argv, index, flag));
      return true;
    case "--timeout":
      state.timeoutMs = parseTimeout(nextValue(argv, index, flag));
      return true;
    case "--proxy":
      state.proxyUrl = parseProxy(nextValue(argv, index, flag));
      return true;
    case "--no-color":
      state.color = false;
      return true;
    default:
      return false;
  }
}

function sharedOptionTakesValue(flag: string): boolean {
  return ["--format", "--output", "-o", "--min-score", "--max-skip-ratio", "--fail-on", "--timeout", "--proxy"].includes(flag);
}

function initialSharedState(env: NodeJS.ProcessEnv, colorDefault: boolean): SharedFetchGateState {
  return {
    format: null,
    outputPath: null,
    minScore: null,
    maxConfidenceDrop: null,
    failOn: null,
    timeoutMs: 15_000,
    proxyUrl: env.SHOPGRADE_PROXY_URL?.trim().replace(/\/+$/, "") || null,
    color: colorDefault && !env.NO_COLOR,
  };
}

function parseAudit(args: string[], env: NodeJS.ProcessEnv, colorDefault: boolean): AuditCommandOptions {
  const state = initialSharedState(env, colorDefault);
  let target: string | null = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--") continue;
    if (consumeSharedOption(args, index, arg, state)) {
      if (sharedOptionTakesValue(arg)) index += 1;
      continue;
    }
    if (arg.startsWith("-") && arg !== "-") throw new CliUsageError(`Unknown option "${arg}".`);
    if (target !== null) throw new CliUsageError(`Unexpected extra argument "${arg}". Pass one URL, file path or "-" for stdin.`);
    target = arg;
  }
  if (target === null) {
    throw new CliUsageError("Missing audit target. Example: shopgrade audit https://store.example");
  }
  return {
    command: "audit",
    target,
    format: state.format ?? "human",
    outputPath: state.outputPath,
    minScore: state.minScore,
    maxConfidenceDrop: state.maxConfidenceDrop,
    failOn: state.failOn,
    timeoutMs: state.timeoutMs,
    proxyUrl: state.proxyUrl,
    color: state.color,
  };
}

function parseCrawl(args: string[], env: NodeJS.ProcessEnv, colorDefault: boolean): CrawlCommandOptions {
  const state = initialSharedState(env, colorDefault);
  let target: string | null = null;
  let maxPages = 10;
  let maxDepth = 2;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--") continue;
    if (arg === "--max-pages") {
      maxPages = parseBoundedInt(nextValue(args, index, arg), arg, 1, 200);
      index += 1;
      continue;
    }
    if (arg === "--depth") {
      maxDepth = parseBoundedInt(nextValue(args, index, arg), arg, 0, 10);
      index += 1;
      continue;
    }
    if (consumeSharedOption(args, index, arg, state)) {
      if (sharedOptionTakesValue(arg)) index += 1;
      continue;
    }
    if (arg.startsWith("-") && arg !== "-") throw new CliUsageError(`Unknown option "${arg}".`);
    if (target !== null) throw new CliUsageError(`Unexpected extra argument "${arg}". Pass one start URL for crawl.`);
    target = arg;
  }
  if (target === null) {
    throw new CliUsageError("Missing crawl start URL. Example: shopgrade crawl https://store.example --max-pages 20");
  }
  if (!/^https?:\/\//i.test(target)) {
    throw new CliUsageError("crawl requires an http:// or https:// URL.");
  }
  return {
    command: "crawl",
    target,
    format: state.format ?? "human",
    outputPath: state.outputPath,
    maxPages,
    maxDepth,
    minScore: state.minScore,
    maxConfidenceDrop: state.maxConfidenceDrop,
    failOn: state.failOn,
    timeoutMs: state.timeoutMs,
    proxyUrl: state.proxyUrl,
    color: state.color,
  };
}

function parseCompare(args: string[], env: NodeJS.ProcessEnv, colorDefault: boolean): CompareCommandOptions {
  let format: CompareFormat | null = null;
  let outputPath: string | null = null;
  let failOnRegression = false;
  let minScore: number | null = null;
  let color = colorDefault && !env.NO_COLOR;
  const positionals: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    switch (arg) {
      case "--":
        break;
      case "--json":
        format = "json";
        break;
      case "--markdown":
      case "--md":
        format = "markdown";
        break;
      case "--format":
        format = parseFormat(nextValue(args, index, arg), COMPARE_FORMATS, arg) as CompareFormat;
        index += 1;
        break;
      case "--output":
      case "-o":
        outputPath = nextValue(args, index, arg);
        index += 1;
        break;
      case "--fail-on-regression":
        failOnRegression = true;
        break;
      case "--min-score":
        minScore = parseScore(nextValue(args, index, arg), arg);
        index += 1;
        break;
      case "--no-color":
        color = false;
        break;
      default:
        if (arg.startsWith("-") && arg !== "-") throw new CliUsageError(`Unknown option "${arg}".`);
        positionals.push(arg);
    }
  }
  if (positionals.length < 2) {
    throw new CliUsageError("compare requires two saved audit reports: shopgrade compare <before.json> <after.json>.");
  }
  if (positionals.length > 2) {
    throw new CliUsageError(`Unexpected extra argument "${positionals[2]}". compare accepts exactly two report files.`);
  }
  return {
    command: "compare",
    before: positionals[0]!,
    after: positionals[1]!,
    format: format ?? "human",
    outputPath,
    failOnRegression,
    minScore,
    color,
  };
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

  const command = args[0];
  if (command === "audit") return parseAudit(args.slice(1), env, colorDefault);
  if (command === "crawl") return parseCrawl(args.slice(1), env, colorDefault);
  if (command === "compare") return parseCompare(args.slice(1), env, colorDefault);
  if (command === undefined) {
    throw new CliUsageError('Missing command. Try: shopgrade audit <url|file>, shopgrade crawl <url> or shopgrade compare <before.json> <after.json>.');
  }
  throw new CliUsageError(`Unknown command "${command}". Supported commands: audit, crawl, compare.`);
}

export const HELP_TEXT = `ShopGrade CLI - audit Shopify storefronts from the terminal

Usage
  shopgrade audit <url | file.html | -> [options]
  shopgrade crawl <url> [options]
  shopgrade compare <before.json> <after.json> [options]
  shopgrade audit https://store.example --markdown -o report.md
  shopgrade audit snapshot.html --json --min-score 80
  shopgrade crawl https://store.example --max-pages 20 --depth 2 --format sarif -o shopgrade.sarif
  shopgrade compare before.json after.json --fail-on-regression

Commands
  audit <target>       Audit a live URL (http/https), a saved HTML file, or "-" to read HTML from stdin.
  crawl <url>          Discover same-origin links and sitemap.xml URLs, audit each page and aggregate the results.
  compare <before> <after>
                       Diff two saved audit JSON reports by score, category and check.
  help                 Show this help.
  version              Print the CLI version.

Output options
  --json               Print JSON (full AuditReport, crawl result or comparison diff).
  --markdown, --md     Print a Markdown report (for PR comments, tickets or docs).
  --format <format>    Explicit format: human | json | markdown | sarif | junit
                       (compare supports human, json and markdown).
  --sarif              Shorthand for --format sarif (SARIF 2.1.0 for code scanning).
  --junit              Shorthand for --format junit (JUnit XML for CI test reports).
  -o, --output <file>  Write the output to a file instead of stdout.
  --no-color           Disable ANSI colors in the human summary.

Fetch options (audit and crawl)
  --proxy <url>        Fetch pages through a self-hosted ShopGrade backend (/api/fetch-store)
                       instead of directly. Also reads SHOPGRADE_PROXY_URL.
  --timeout <seconds>  Network timeout for direct fetches (1-120, default 15).

Crawl options
  --max-pages <n>      Maximum pages to audit (1-200, default 10).
  --depth <n>          Maximum link depth from the start URL (0-10, default 2).
                       Sitemap URLs are treated as depth 1. Failed pages are reported and skipped.

Compare options
  --fail-on-regression  Exit 2 when the overall score, a category or a check regresses.
  --min-score <0-100>   Exit 2 when the after report's overall score is below this value.

CI gate options (exit code 2 when the run completes but a gate fails)
  --min-score <0-100>       Fail when the overall score (crawl: average) is below this value.
  --max-skip-ratio <0-1>    Fail when skipped check weight (1 - confidence) exceeds this share.
  --fail-on <impact>        Fail when any check with this impact or higher fails
                            (critical | high | medium | low). For crawl, any page counts.

Exit codes
  0  Run completed and all configured gates passed.
  1  Usage, network, file or parsing error (no report produced).
  2  Run completed but a gate or regression check failed.

Privacy
  Only target URLs (and sitemap.xml for crawl) are requested. URLs stored in reports have query
  strings and fragments removed. JSON and Markdown reports contain no raw HTML or page copy.
`;
