import type { ParsedAssistantQuery } from "../query-parser";

export interface ConfirmedDemoOrder {
  productId: string;
  quantity: number;
  postalCode?: string;
}

export function parseConfirmedDemoOrder(message: string): ConfirmedDemoOrder | null {
  const match = /^(?:please\s+)?(?:place|confirm|create|make)\s+(?:a\s+)?demo\s+order\s+for\s+(?:(?:product(?:\s+id)?|sku)\s*[:#]?\s*)?([a-z0-9][a-z0-9-]{2,159})(?:\s+(?:qty|quantity)\s*[:=]?\s*(\d{1,2}))?(?:\s+to\s+(\d{6}))?[.\s]*$/i.exec(message.trim());
  if (!match) return null;
  const quantity = Number(match[2] ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return null;
  return { productId: match[1]!.toLowerCase(), quantity, ...(match[3] ? { postalCode: match[3] } : {}) };
}

export function publicCatalogPlan(parsed: ParsedAssistantQuery): string | null {
  if (parsed.baseIntent !== "product" || !parsed.searchQuery) return null;
  return JSON.stringify({
    productType: parsed.searchQuery,
    category: parsed.categorySlug,
    size: parsed.size,
    color: parsed.color,
    gender: parsed.gender,
    minPriceMinor: parsed.minPriceMinor,
    maxPriceMinor: parsed.maxPriceMinor,
    cheapest: parsed.wantsCheapest,
    highestRated: parsed.wantsBestRated,
  });
}

export function isSingleCatalogSearchCall(calls: unknown): boolean {
  if (!Array.isArray(calls) || calls.length !== 1) return false;
  const call = calls[0];
  if (!call || typeof call !== "object" || call.function?.name !== "search_products") return false;
  let args: unknown = call.function.arguments;
  try {
    if (typeof args === "string") {
      if (args.length > 1_500) return false;
      args = JSON.parse(args);
    }
  } catch { return false; }
  if (!args || typeof args !== "object" || Array.isArray(args)) return false;
  const record = args as Record<string, unknown>;
  if (Object.keys(record).some((key) => !["query", "limit", "category", "min_price", "max_price"].includes(key))) return false;
  if (typeof record.query !== "string" || record.query.trim().length === 0 || record.query.length > 300) return false;
  if (record.limit !== undefined && (typeof record.limit !== "number" || !Number.isInteger(record.limit) || record.limit < 1 || record.limit > 8)) return false;
  if (record.category !== undefined && (typeof record.category !== "string" || record.category.length > 80)) return false;
  for (const key of ["min_price", "max_price"]) {
    const value = record[key];
    if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 10_000_000)) return false;
  }
  return true;
}

export function storedDemoEta(events: readonly { type: string; metadata?: unknown }[]): { from: string; to: string } | null {
  for (const event of [...events].reverse()) {
    if (event.type !== "demo.order_placed") continue;
    if (!event.metadata || typeof event.metadata !== "object" || Array.isArray(event.metadata)) return null;
    const { etaFrom, etaTo } = event.metadata as Record<string, unknown>;
    const valid = (date: unknown): date is string => {
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
      const time = new Date(date + "T00:00:00Z");
      return Number.isFinite(time.getTime()) && time.toISOString().slice(0, 10) === date;
    };
    return valid(etaFrom) && valid(etaTo) && etaFrom <= etaTo ? { from: etaFrom, to: etaTo } : null;
  }
  return null;
}


export function containsSensitiveCredentials(message: string): boolean {
  return /\b(?:password|passcode|otp|cvv|upi\s+pin|api\s*key|access\s*token)\s*(?:is\s+|[:=]\s*)\S+/i.test(message)
    || /\b(?:\d[ -]?){12,18}\d\b/.test(message)
    || /\b(?:sk|rk)-[A-Za-z0-9_-]{12,}\b/.test(message);
}

export function redactCatalogPersonalData(query: string): string {
  return query
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, " ")
    .replace(/\bSG-[A-Z0-9]{2,}-[A-Z0-9]{2,}\b/gi, " ")
    .replace(/(?:\+91[ -]?)?\b[6-9]\d{9}\b/g, " ")
    .replace(/\s+/g, " ").trim();
}
