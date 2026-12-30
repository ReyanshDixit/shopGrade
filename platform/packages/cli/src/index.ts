export { CLI_VERSION, auditTarget, runCli, type CliIo } from "./runner";
export { CliUsageError, HELP_TEXT, parseArgs, type AuditCommandOptions, type OutputFormat, type ParsedCommand } from "./args";
export { FetchError, fetchHtmlDirect, fetchHtmlViaProxy, type FetchedPage, type FetchHtmlOptions } from "./fetcher";
export { evaluateGates, formatHumanReport, makePaint, type GateOptions, type GateResult, type Paint } from "./output";
