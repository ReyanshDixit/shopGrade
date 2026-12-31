import { readFile, writeFile } from "node:fs/promises";
import { auditHtml, redactUrl, renderMarkdownReport, type AuditMode, type AuditReport } from "@shopgrade/core";
import {
  CliUsageError,
  HELP_TEXT,
  parseArgs,
  type AuditCommandOptions,
  type CompareCommandOptions,
  type CrawlCommandOptions,
} from "./args";
import {
  CompareError,
  compareOptionsFromCommand,
  compareReports,
  evaluateCompareGates,
  formatHumanCompare,
  formatMarkdownCompare,
  loadAuditReport,
} from "./compare";
import { crawlSite, evaluateCrawlGates } from "./crawl";
import { FetchError, fetchHtmlDirect, fetchHtmlViaProxy, type FetchedPage } from "./fetcher";
import { renderJunit, renderSarif } from "./formats";
import {
  evaluateGates,
  formatHumanCrawl,
  formatHumanReport,
  formatMarkdownCrawl,
  makePaint,
} from "./output";

export const CLI_VERSION = "1.0.0";
const MAX_SNAPSHOT_BYTES = 5 * 1024 * 1024;

export interface CliIo {
  stdout: (chunk: string) => void;
  stderr: (chunk: string) => void;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  colorDefault?: boolean;
  now?: () => number;
  readStdin?: () => Promise<string>;
  readFileImpl?: (path: string) => Promise<string>;
  writeFileImpl?: (path: string, data: string) => Promise<void>;
}

async function readStream(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buffer.length;
    if (total > MAX_SNAPSHOT_BYTES) throw new CliUsageError("HTML on stdin exceeds the 5 MB snapshot limit.");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function isHttpUrl(target: string): boolean {
  return /^https?:\/\//i.test(target);
}

function looksLikeUnsupportedScheme(target: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(target) && !/^[a-z]:[\\/]/i.test(target) && !isHttpUrl(target);
}

interface ResolvedInput {
  html: string;
  url: string | null;
  mode: AuditMode;
  headers: Record<string, string>;
}

async function loadHtmlFile(path: string, read: (path: string) => Promise<string>): Promise<string> {
  let html: string;
  try {
    html = await read(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") throw new FetchError(`File not found: ${path}`);
    throw new FetchError(`Could not read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (Buffer.byteLength(html, "utf8") > MAX_SNAPSHOT_BYTES) {
    throw new FetchError(`HTML snapshot is larger than the ${MAX_SNAPSHOT_BYTES / (1024 * 1024)} MB limit.`);
  }
  if (html.trim().length === 0) throw new FetchError(`HTML snapshot ${path} is empty.`);
  return html;
}

async function resolveInput(target: string, options: AuditCommandOptions, io: CliIo): Promise<ResolvedInput> {
  if (target === "-") {
    const readStdin = io.readStdin ?? (() => readStream(process.stdin));
    const html = await readStdin();
    if (Buffer.byteLength(html, "utf8") > MAX_SNAPSHOT_BYTES) {
      throw new FetchError(`HTML snapshot is larger than the ${MAX_SNAPSHOT_BYTES / (1024 * 1024)} MB limit.`);
    }
    if (html.trim().length === 0) throw new FetchError("No HTML was received on stdin.");
    return { html, url: null, mode: "snapshot", headers: {} };
  }
  if (isHttpUrl(target)) {
    const fetchOptions = { timeoutMs: options.timeoutMs, fetchImpl: io.fetchImpl };
    const page: FetchedPage = options.proxyUrl
      ? await fetchHtmlViaProxy(target, options.proxyUrl, fetchOptions)
      : await fetchHtmlDirect(target, fetchOptions);
    return { html: page.html, url: page.finalUrl, mode: "live", headers: page.headers };
  }
  if (looksLikeUnsupportedScheme(target)) {
    throw new FetchError(`Unsupported URL scheme in "${target}". Use http://, https://, a local HTML file, or "-" for stdin.`);
  }
  const read = io.readFileImpl ?? ((path: string) => readFile(path, "utf8"));
  const html = await loadHtmlFile(target, read);
  return { html, url: null, mode: "snapshot", headers: {} };
}

export async function auditTarget(target: string, options: AuditCommandOptions, io: CliIo): Promise<AuditReport> {
  const started = (io.now ?? Date.now)();
  const input = await resolveInput(target, options, io);
  const report = auditHtml(input.html, {
    url: input.url,
    mode: input.mode,
    httpHeaders: input.headers,
    now: started,
  });
  return { ...report, url: redactUrl(report.url), durationMs: Math.max(0, (io.now ?? Date.now)() - started) };
}

function usageHint(): string {
  return "Run shopgrade --help for usage.";
}

async function writeOutput(path: string, data: string, io: CliIo): Promise<void> {
  const write = io.writeFileImpl ?? ((target: string, content: string) => writeFile(target, content, "utf8"));
  await write(path, data);
}

async function runAuditCommand(options: AuditCommandOptions, io: CliIo): Promise<number> {
  const report = await auditTarget(options.target, options, io);
  let rendered: string;
  switch (options.format) {
    case "json":
      rendered = `${JSON.stringify(report, null, 2)}\n`;
      break;
    case "markdown":
      rendered = renderMarkdownReport(report);
      break;
    case "sarif":
      rendered = renderSarif([{ report }]);
      break;
    case "junit":
      rendered = renderJunit([{ report }]);
      break;
    default:
      rendered = formatHumanReport(report, makePaint(options.color));
  }
  const gate = evaluateGates(report, {
    minScore: options.minScore,
    maxSkipRatio: options.maxConfidenceDrop,
    failOn: options.failOn,
  });
  if (options.outputPath) {
    await writeOutput(options.outputPath, rendered, io);
    io.stderr(`Report written to ${options.outputPath} (score ${report.score.overall}/100, grade ${report.score.grade}).\n`);
  } else {
    io.stdout(rendered);
  }
  if (!gate.ok) {
    for (const reason of gate.reasons) io.stderr(`Gate failed: ${reason}\n`);
    return 2;
  }
  return 0;
}

async function runCrawlCommand(options: CrawlCommandOptions, io: CliIo): Promise<number> {
  const result = await crawlSite(options, { fetchImpl: io.fetchImpl, now: io.now });
  let rendered: string;
  const entries = result.pages.map((page) => ({
    report: page.report,
    label: page.report.url ?? page.url,
  }));
  switch (options.format) {
    case "json":
      rendered = `${JSON.stringify(result, null, 2)}\n`;
      break;
    case "markdown":
      rendered = formatMarkdownCrawl(result);
      break;
    case "sarif":
      rendered = renderSarif(entries);
      break;
    case "junit":
      rendered = renderJunit(entries);
      break;
    default:
      rendered = formatHumanCrawl(result, makePaint(options.color));
  }
  const gate = evaluateCrawlGates(result, {
    minScore: options.minScore,
    maxSkipRatio: options.maxConfidenceDrop,
    failOn: options.failOn,
  });
  if (options.outputPath) {
    await writeOutput(options.outputPath, rendered, io);
    io.stderr(
      `Crawl report written to ${options.outputPath} (${result.pageCount} page(s), average ${result.averageScore ?? "n/a"}/100).\n`,
    );
  } else {
    io.stdout(rendered);
  }
  if (!gate.ok) {
    for (const reason of gate.reasons) io.stderr(`Gate failed: ${reason}\n`);
    return 2;
  }
  return 0;
}

async function runCompareCommand(options: CompareCommandOptions, io: CliIo): Promise<number> {
  const read = io.readFileImpl ?? ((path: string) => readFile(path, "utf8"));
  const before = await loadAuditReport(options.before, read);
  const after = await loadAuditReport(options.after, read);
  const result = compareReports(before, after);
  let rendered: string;
  switch (options.format) {
    case "json":
      rendered = `${JSON.stringify(result, null, 2)}\n`;
      break;
    case "markdown":
      rendered = formatMarkdownCompare(result);
      break;
    default:
      rendered = formatHumanCompare(result, makePaint(options.color));
  }
  const gate = evaluateCompareGates(result, compareOptionsFromCommand(options));
  if (options.outputPath) {
    await writeOutput(options.outputPath, rendered, io);
    io.stderr(
      `Comparison written to ${options.outputPath} (overall ${result.overall.before} → ${result.overall.after}).\n`,
    );
  } else {
    io.stdout(rendered);
  }
  if (!gate.ok) {
    for (const reason of gate.reasons) io.stderr(`Gate failed: ${reason}\n`);
    return 2;
  }
  return 0;
}

export async function runCli(argv: readonly string[], io: CliIo): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs(argv, io.env ?? process.env, io.colorDefault ?? false);
  } catch (error) {
    if (error instanceof CliUsageError) {
      io.stderr(`Error: ${error.message}\n${usageHint()}\n`);
      return 1;
    }
    throw error;
  }
  if (parsed.command === "help") {
    io.stdout(HELP_TEXT);
    return 0;
  }
  if (parsed.command === "version") {
    io.stdout(`${CLI_VERSION}\n`);
    return 0;
  }

  try {
    if (parsed.command === "audit") return await runAuditCommand(parsed, io);
    if (parsed.command === "crawl") return await runCrawlCommand(parsed, io);
    return await runCompareCommand(parsed, io);
  } catch (error) {
    if (error instanceof CliUsageError) {
      io.stderr(`Error: ${error.message}\n${usageHint()}\n`);
      return 1;
    }
    if (error instanceof CompareError) {
      io.stderr(`Comparison failed: ${error.message}\n`);
      return 1;
    }
    if (error instanceof FetchError) {
      const label = parsed.command === "crawl" ? "Crawl failed" : "Audit failed";
      io.stderr(`${label}: ${error.message}\n`);
      return 1;
    }
    const label = parsed.command === "crawl" ? "Crawl failed" : parsed.command === "compare" ? "Comparison failed" : "Audit failed";
    io.stderr(`${label}: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}
