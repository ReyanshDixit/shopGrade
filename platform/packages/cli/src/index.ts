export { CLI_VERSION, auditTarget, runCli, type CliIo } from "./runner";
export {
  CliUsageError,
  HELP_TEXT,
  parseArgs,
  type AuditCommandOptions,
  type CompareCommandOptions,
  type CompareFormat,
  type CrawlCommandOptions,
  type HelpCommand,
  type OutputFormat,
  type ParsedCommand,
  type VersionCommand,
} from "./args";
export {
  CompareError,
  compareOptionsFromCommand,
  compareReports,
  evaluateCompareGates,
  formatHumanCompare,
  formatMarkdownCompare,
  loadAuditReport,
  parseAuditReportJson,
  type CategoryChange,
  type ChangeDirection,
  type CheckChange,
  type CompareGateResult,
  type CompareReport,
} from "./compare";
export {
  aggregateCrawl,
  crawlSite,
  evaluateCrawlGates,
  type CrawlFailedPage,
  type CrawlGateResult,
  type CrawlIo,
  type CrawlPage,
  type CrawlReport,
} from "./crawl";
export { FetchError, fetchHtmlDirect, fetchHtmlViaProxy, type FetchedPage, type FetchHtmlOptions } from "./fetcher";
export { renderJunit, renderSarif, type SarifReportEntry } from "./formats";
export {
  evaluateGates,
  formatHumanCrawl,
  formatHumanReport,
  formatMarkdownCrawl,
  makePaint,
  type GateOptions,
  type GateResult,
  type Paint,
} from "./output";
