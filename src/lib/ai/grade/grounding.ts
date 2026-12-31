/**
 * Grounded-claim validation for model-authored text.
 *
 * Goes beyond currency strings and order numbers: percentages, durations,
 * explicit dates, URLs and email addresses in a model reply must all appear in
 * the supplied grounded facts (tool output, approved policy excerpts or the
 * deterministic draft). If any claim is ungrounded the caller must fall back
 * to the deterministic reply.
 */

export type ClaimKind =
  | "currency"
  | "order_number"
  | "percent"
  | "duration"
  | "date"
  | "url"
  | "email";

export interface UngroundedClaim {
  kind: ClaimKind;
  value: string;
}

export interface GroundingResult {
  ok: boolean;
  violations: UngroundedClaim[];
}

const AMOUNT_PATTERN = /(?:₹|rs\.?\s*|inr\s*)(\d[\d,]*(?:\.\d+)?)/gi;
const ORDER_PATTERN = /\bSG-[A-Z0-9]{2,}-[A-Z0-9]{2,}\b/g;
const PERCENT_PATTERN = /\b(\d+(?:\.\d+)?)\s*%/g;
const DURATION_PATTERN =
  /\b(\d+(?:\s*[–—-]\s*\d+)?)\s*(business\s+|working\s+)?(days?|hours?|minutes?|weeks?|months?)\b/gi;
const DATE_ISO_PATTERN = /\b(\d{4}-\d{2}-\d{2})\b/g;
const DATE_TEXT_PATTERN =
  /\b(\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4})\b/gi;
const URL_PATTERN = /\bhttps?:\/\/[^\s)\]"'<>]+/gi;
const PATH_URL_PATTERN = /(?:^|[\s(])(\/(?:policies|products|account|checkout|assistant)[A-Za-z0-9/_#?=&.-]*)/g;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

function normalizeAmount(value: string): string {
  return value.replace(/,/g, "").replace(/\.0+$/, "");
}

function normalizeDuration(number: string, qualifier: string | undefined, unit: string): string {
  const normalizedNumber = number.replace(/\s*[–—-]\s*/g, "-").replace(/\s+/g, "");
  const normalizedQualifier = (qualifier ?? "").trim().toLowerCase();
  const normalizedUnit = unit.toLowerCase();
  return `${normalizedNumber} ${normalizedQualifier ? `${normalizedQualifier} ` : ""}${normalizedUnit}`.replace(/\s+/g, " ").trim();
}

const MONTH_NUMBERS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

/** Timezone-independent date normalization (raw text plus YYYY-MM-DD). */
function normalizeDate(value: string): string[] {
  const raw = value.trim().toLowerCase().replace(/\s+/g, " ");
  const results = [raw];
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    results.push(raw);
    return results;
  }
  const textMatch = /^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/.exec(raw);
  if (textMatch) {
    const month = MONTH_NUMBERS[textMatch[2]!.slice(0, 3)];
    if (month) {
      results.push(`${textMatch[3]}-${month}-${textMatch[1]!.padStart(2, "0")}`);
    }
  }
  return results;
}

function extractCurrency(text: string): string[] {
  return [...text.matchAll(AMOUNT_PATTERN)].map((match) => normalizeAmount(match[1]!));
}

function extractOrderNumbers(text: string): string[] {
  return [...text.matchAll(ORDER_PATTERN)].map((match) => match[0].toUpperCase());
}

function extractPercents(text: string): string[] {
  return [...text.matchAll(PERCENT_PATTERN)].map((match) => match[1]!);
}

function extractDurations(text: string): string[] {
  return [...text.matchAll(DURATION_PATTERN)].map((match) =>
    normalizeDuration(match[1]!, match[2], match[3]!),
  );
}

function extractDates(text: string): string[] {
  return [
    ...[...text.matchAll(DATE_ISO_PATTERN)].map((match) => match[1]!),
    ...[...text.matchAll(DATE_TEXT_PATTERN)].map((match) => match[1]!),
  ];
}

function extractUrls(text: string): string[] {
  const urls = [...text.matchAll(URL_PATTERN)].map((match) =>
    match[0].replace(/[.,;:!?]+$/, "").toLowerCase(),
  );
  for (const match of text.matchAll(PATH_URL_PATTERN)) {
    if (match[1]) urls.push(match[1].toLowerCase().replace(/[.,;:!?]+$/, ""));
  }
  // A path that is part of a full URL is already covered; dedupe later.
  return urls;
}

function extractEmails(text: string): string[] {
  return [...text.matchAll(EMAIL_PATTERN)].map((match) => match[0].toLowerCase());
}

function allowedSets(facts: string) {
  const lower = facts.toLowerCase();
  return {
    amounts: new Set(extractCurrency(facts)),
    orders: new Set(extractOrderNumbers(facts)),
    percents: new Set(extractPercents(facts)),
    durations: new Set(extractDurations(facts)),
    dates: new Set(extractDates(facts).flatMap(normalizeDate)),
    urls: new Set(extractUrls(facts)),
    emails: new Set(extractEmails(facts)),
    lower,
  };
}

/** Returns every claim in `text` that is not present in `allowedFacts`. */
export function findUngroundedClaims(text: string, allowedFacts: string): UngroundedClaim[] {
  const allowed = allowedSets(allowedFacts);
  const violations: UngroundedClaim[] = [];

  for (const value of extractCurrency(text)) {
    if (!allowed.amounts.has(value)) violations.push({ kind: "currency", value });
  }
  for (const value of extractOrderNumbers(text)) {
    if (!allowed.orders.has(value)) violations.push({ kind: "order_number", value });
  }
  for (const value of extractPercents(text)) {
    if (!allowed.percents.has(value)) violations.push({ kind: "percent", value });
  }
  for (const value of extractDurations(text)) {
    if (!allowed.durations.has(value)) violations.push({ kind: "duration", value });
  }
  for (const value of extractDates(text)) {
    const variants = normalizeDate(value);
    if (!variants.some((variant) => allowed.dates.has(variant))) {
      violations.push({ kind: "date", value });
    }
  }
  for (const value of extractUrls(text)) {
    if (!allowed.urls.has(value) && !allowed.lower.includes(value)) {
      violations.push({ kind: "url", value });
    }
  }
  for (const value of extractEmails(text)) {
    if (!allowed.emails.has(value)) violations.push({ kind: "email", value });
  }
  return violations;
}

export function validateGroundedClaims(text: string, allowedFacts: string): GroundingResult {
  const violations = findUngroundedClaims(text, allowedFacts);
  return { ok: violations.length === 0, violations };
}
