import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export const POLICY_CONTENT_DIR = path.join(process.cwd(), "content", "policies");

export interface PolicySection {
  slug: string;
  heading: string;
  level: 2 | 3;
  markdown: string;
  plainText: string;
}

export interface PolicyDoc {
  slug: string;
  title: string;
  summary: string;
  updatedAt: string;
  order: number;
  category: string;
  aliases: string[];
  body: string;
  sections: PolicySection[];
  readingMinutes: number;
  /** Versioned knowledge metadata (see docs/policy-audit/RAG-INGESTION-CONTRACT.md). */
  docId: string;
  version: string;
  audience: string;
  approvalStatus: string;
  owner: string;
  effectiveDate: string;
  sourceEvidence: string;
  citationUrl: string;
}

export interface PolicySearchHit {
  slug: string;
  title: string;
  category: string;
  href: string;
  heading: string | null;
  excerpt: string;
  score: number;
  updatedAt: string;
}

interface ParsedFrontmatter {
  meta: Record<string, string | string[]>;
  body: string;
}

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for",
  "from", "how", "i", "if", "in", "is", "it", "me", "my", "of", "on", "or",
  "please", "policy", "shopgrade", "tell", "that", "the", "their", "there",
  "this", "to", "what", "when", "where", "which", "who", "why", "will", "with",
  "you", "your", "about", "have", "has", "much", "many", "long", "get", "need",
]);

const QUERY_EXPANSIONS: Record<string, string[]> = {
  "money back": ["refund"],
  refund: ["refund", "money back", "return"],
  refunds: ["refund"],
  return: ["returns", "return", "refund", "exchange"],
  returns: ["returns", "return", "refund"],
  exchange: ["returns", "exchange", "size"],
  replace: ["returns", "replacement", "warranty"],
  replacement: ["returns", "replacement", "warranty"],
  cancel: ["cancellation", "cancel"],
  cancellation: ["cancellation", "cancel"],
  cancelled: ["cancellation"],
  delivery: ["shipping", "delivery"],
  shipping: ["shipping", "delivery"],
  ship: ["shipping"],
  track: ["shipping", "tracking", "order"],
  tracking: ["shipping", "tracking"],
  pincode: ["shipping", "serviceable"],
  courier: ["shipping"],
  cod: ["payments", "cash on delivery"],
  "cash on delivery": ["payments", "cod"],
  upi: ["payments", "upi"],
  razorpay: ["payments", "razorpay"],
  stripe: ["payments", "stripe"],
  card: ["payments", "card"],
  payment: ["payments"],
  payments: ["payments"],
  pay: ["payments"],
  password: ["account", "password", "reset"],
  account: ["account"],
  verify: ["account", "verification"],
  verification: ["account", "email"],
  delete: ["account", "deletion"],
  privacy: ["privacy", "data"],
  data: ["privacy", "data"],
  cookies: ["cookies", "cookie"],
  cookie: ["cookies", "cookie"],
  warranty: ["warranty", "guarantee", "defective"],
  guarantee: ["warranty"],
  defective: ["warranty", "returns"],
  "how long": ["timeline", "business days", "days"],
  "how soon": ["timeline", "business days", "days"],
  "how many days": ["timeline", "business days", "days"],
  "when will": ["timeline", "business days", "days"],
  timeline: ["timeline", "business days", "days"],
  when: ["timeline", "days"],
  terms: ["terms"],
  faq: ["faq"],
  support: ["faq", "contact"],
};

function slugifyHeading(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function stripMarkdown(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`#>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseFrontmatter(raw: string): ParsedFrontmatter {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { meta: {}, body: normalized.trim() };
  }
  const end = normalized.indexOf("\n---\n", 4);
  if (end === -1) return { meta: {}, body: normalized.trim() };
  const header = normalized.slice(4, end).split("\n");
  const body = normalized.slice(end + 5).trim();
  const meta: Record<string, string | string[]> = {};
  let listKey: string | null = null;
  for (const line of header) {
    if (listKey && /^\s+-\s+/.test(line)) {
      const item = line.replace(/^\s+-\s+/, "").trim().replace(/^["']|["']$/g, "");
      const existing = meta[listKey];
      meta[listKey] = Array.isArray(existing) ? [...existing, item] : [item];
      continue;
    }
    listKey = null;
    const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1]!;
    const rawValue = match[2]!.trim();
    if (rawValue === "") {
      listKey = key;
      meta[key] = [];
    } else {
      meta[key] = rawValue.replace(/^["']|["']$/g, "");
    }
  }
  return { meta, body };
}

function stringMeta(meta: Record<string, string | string[]>, key: string): string {
  const value = meta[key];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function listMeta(meta: Record<string, string | string[]>, key: string): string[] {
  const value = meta[key];
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof value === "string" && value.trim()) {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

export function parsePolicyMarkdown(raw: string, fallbackSlug?: string): PolicyDoc {
  const { meta, body } = parseFrontmatter(raw);
  const title = stringMeta(meta, "title");
  const slug = stringMeta(meta, "slug") || fallbackSlug || "";
  if (!title || !slug) {
    throw new Error(`Policy document is missing title or slug (${fallbackSlug ?? "unknown"})`);
  }
  const sections: PolicySection[] = [];
  const usedSlugs = new Map<string, number>();
  let current: { heading: string; level: 2 | 3; lines: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    const base = slugifyHeading(current.heading) || "section";
    const seen = usedSlugs.get(base) ?? 0;
    usedSlugs.set(base, seen + 1);
    const sectionSlug = seen === 0 ? base : `${base}-${seen + 1}`;
    const markdown = current.lines.join("\n").trim();
    sections.push({
      slug: sectionSlug,
      heading: current.heading,
      level: current.level,
      markdown,
      plainText: stripMarkdown(markdown),
    });
  };

  for (const line of body.split("\n")) {
    const heading = /^(##|###)\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flush();
      current = {
        heading: heading[2]!.replace(/\s+#+$/, ""),
        level: heading[1] === "##" ? 2 : 3,
        lines: [],
      };
    } else if (current) {
      current.lines.push(line);
    }
  }
  flush();

  const plainBody = stripMarkdown(body);
  const updatedAt = stringMeta(meta, "updatedAt") || new Date().toISOString().slice(0, 10);
  return {
    slug,
    title,
    summary: stringMeta(meta, "summary"),
    updatedAt,
    order: Number.parseInt(stringMeta(meta, "order") || "999", 10),
    category: stringMeta(meta, "category") || "Policies",
    aliases: listMeta(meta, "aliases"),
    body,
    sections,
    readingMinutes: Math.max(1, Math.ceil(plainBody.split(/\s+/).length / 210)),
    docId: stringMeta(meta, "docId") || `SG-POL-${slug.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}`,
    version: stringMeta(meta, "version") || updatedAt,
    audience: (stringMeta(meta, "audience") || "public").toLowerCase(),
    // Empty means "not explicitly set": the knowledge index only admits slugs
    // on the approved-public allowlist (see src/lib/ai/grade/knowledge.ts).
    approvalStatus: stringMeta(meta, "approvalStatus").toLowerCase(),
    owner: stringMeta(meta, "owner"),
    effectiveDate: stringMeta(meta, "effectiveDate") || updatedAt,
    sourceEvidence: stringMeta(meta, "sourceEvidence") || `content/policies/${slug}.md`,
    citationUrl: stringMeta(meta, "citationUrl") || `/policies/${slug}`,
  };
}

let cache: PolicyDoc[] | null = null;

function loadAll(): PolicyDoc[] {
  if (cache) return cache;
  const files = readdirSync(POLICY_CONTENT_DIR).filter((file) => file.endsWith(".md"));
  const docs = files.map((file) => {
    const raw = readFileSync(path.join(POLICY_CONTENT_DIR, file), "utf8");
    return parsePolicyMarkdown(raw, file.replace(/\.md$/, ""));
  });
  docs.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  cache = docs;
  return docs;
}

/** Test helper: clears the in-process policy cache. */
export function clearPolicyCache(): void {
  cache = null;
}

export interface PolicySummary {
  slug: string;
  title: string;
  summary: string;
  updatedAt: string;
  category: string;
  order: number;
  readingMinutes: number;
  aliases: string[];
  sections: { slug: string; heading: string; level: 2 | 3 }[];
}

export function toPolicySummary(doc: PolicyDoc): PolicySummary {
  return {
    slug: doc.slug,
    title: doc.title,
    summary: doc.summary,
    updatedAt: doc.updatedAt,
    category: doc.category,
    order: doc.order,
    readingMinutes: doc.readingMinutes,
    aliases: [...doc.aliases],
    sections: doc.sections.map((section) => ({
      slug: section.slug,
      heading: section.heading,
      level: section.level,
    })),
  };
}

export function listPolicies(): PolicySummary[] {
  return loadAll().map(toPolicySummary);
}

export function listPolicyDocs(): PolicyDoc[] {
  return loadAll();
}

export function getPolicyBySlug(slug: string): PolicyDoc | null {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;
  const docs = loadAll();
  const loose = (value: string) => value.toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  const wanted = loose(normalized);
  return (
    docs.find((doc) => doc.slug === normalized) ??
    docs.find((doc) => doc.aliases.some((alias) => loose(alias) === wanted)) ??
    null
  );
}

export function getRelatedPolicies(slug: string, limit = 4): PolicySummary[] {
  const docs = loadAll();
  const current = docs.find((doc) => doc.slug === slug);
  if (!current) return docs.slice(0, limit).map(toPolicySummary);
  const sameCategory = docs.filter(
    (doc) => doc.slug !== slug && doc.category === current.category,
  );
  const others = docs.filter(
    (doc) => doc.slug !== slug && doc.category !== current.category,
  );
  return [...sameCategory, ...others].slice(0, limit).map(toPolicySummary);
}

export function groupPoliciesByCategory(policies: PolicySummary[]): {
  category: string;
  policies: PolicySummary[];
}[] {
  const groups = new Map<string, PolicySummary[]>();
  for (const policy of policies) {
    const list = groups.get(policy.category) ?? [];
    list.push(policy);
    groups.set(policy.category, list);
  }
  return [...groups.entries()].map(([category, items]) => ({
    category,
    policies: items,
  }));
}

function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s₹-]/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function expandTokens(tokens: string[], lowerQuery: string): string[] {
  const expanded = new Set(tokens);
  for (const [phrase, additions] of Object.entries(QUERY_EXPANSIONS)) {
    if (phrase.includes(" ")) {
      if (lowerQuery.includes(phrase)) {
        for (const item of additions) expanded.add(item);
      }
    } else if (tokens.includes(phrase)) {
      for (const item of additions) expanded.add(item);
    }
  }
  return [...expanded];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  const trimmed = needle.trim();
  if (!trimmed) return 0;
  // Whole-word matching for plain words so "take" does not match "mistaken".
  if (/^[a-z0-9]+$/i.test(trimmed)) {
    const matches = haystack.match(new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, "g"));
    return matches ? Math.min(8, matches.length) : 0;
  }
  let count = 0;
  let index = 0;
  while (count < 8) {
    const found = haystack.indexOf(trimmed, index);
    if (found === -1) break;
    count += 1;
    index = found + trimmed.length;
  }
  return count;
}

function excerptFor(text: string, tokens: string[], maxLength = 240): string {
  const clean = stripMarkdown(text);
  const lower = clean.toLowerCase();
  let position = -1;
  for (const token of tokens) {
    const found = lower.indexOf(token);
    if (found !== -1 && (position === -1 || found < position)) position = found;
  }
  if (position === -1) {
    return clean.length > maxLength ? `${clean.slice(0, maxLength - 1).trimEnd()}…` : clean;
  }
  const start = Math.max(0, position - 70);
  const end = Math.min(clean.length, start + maxLength);
  const slice = clean.slice(start, end).trim();
  return `${start > 0 ? "…" : ""}${slice}${end < clean.length ? "…" : ""}`;
}

const DURATION_QUESTION =
  /\b(?:how\s+long|how\s+soon|how\s+many\s+(?:days?|hours?|weeks?)|timeline|when\s+(?:will|do|does|can|should|are|is))\b/i;
const DURATION_PATTERN =
  /\b(?:within\s+|up\s+to\s+|in\s+|after\s+|takes?\s+)?\d+(?:\s*[–-]\s*\d+)?\s*(?:business\s+|working\s+)?(?:days?|hours?|minutes?)\b/gi;

/**
 * For timeline questions ("how long does delivery take?"), picks the densest
 * window of durations in the section instead of the first sentence, so the
 * excerpt shows the actual delivery/refund table rather than preamble.
 */
function excerptAroundDuration(text: string, tokens: string[], maxLength = 280): string | null {
  const clean = stripMarkdown(text);
  const matches = [...clean.matchAll(DURATION_PATTERN)];
  if (matches.length === 0) return null;
  const windowSize = Math.min(maxLength, Math.max(160, clean.length));
  let bestStart = 0;
  let bestScore = -1;
  for (let start = 0; start <= Math.max(0, clean.length - windowSize); start += 24) {
    const end = Math.min(clean.length, start + windowSize);
    const slice = clean.slice(start, end).toLowerCase();
    let score = 0;
    for (const match of matches) {
      if (match.index !== undefined && match.index >= start && match.index < end) score += 1;
    }
    if (start + windowSize >= clean.length) {
      // Final window: also count trailing matches.
      score += 0.01 * matches.filter((m) => (m.index ?? 0) >= end).length;
    }
    for (const token of tokens) {
      if (token.length >= 4 && slice.includes(token)) score += 0.2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
      if (matchScore(matches, start, end) === matches.length) break;
    }
  }
  const end = Math.min(clean.length, bestStart + windowSize);
  let slice = clean.slice(bestStart, end).trim();
  if (bestStart > 0) {
    const firstSpace = slice.indexOf(" ");
    if (firstSpace > 0 && firstSpace < 24) slice = slice.slice(firstSpace + 1);
  }
  if (end < clean.length) {
    const lastSpace = slice.lastIndexOf(" ");
    if (lastSpace > slice.length - 24) slice = slice.slice(0, lastSpace);
  }
  return `${bestStart > 0 ? "…" : ""}${slice}${end < clean.length ? "…" : ""}`;
}

function matchScore(matches: RegExpMatchArray[], start: number, end: number): number {
  let score = 0;
  for (const match of matches) {
    if (match.index !== undefined && match.index >= start && match.index < end) score += 1;
  }
  return score;
}

/**
 * Lightweight deterministic policy retrieval used by the assistant and tests.
 * Ranks sections by alias/title hits, heading hits and body frequency, then
 * returns a short excerpt with a deep link to the best section.
 */
export function searchPolicies(query: string, limit = 3): PolicySearchHit[] {
  const lowerQuery = query.toLowerCase().trim();
  const baseTokens = tokenize(lowerQuery);
  const tokens = expandTokens(baseTokens, lowerQuery);
  const phraseCandidates = Object.keys(QUERY_EXPANSIONS).filter((phrase) => lowerQuery.includes(phrase));
  if (tokens.length === 0 && phraseCandidates.length === 0) return [];

  const hits: PolicySearchHit[] = [];
  for (const doc of loadAll()) {
    const aliasText = [doc.title, doc.slug, ...doc.aliases].join(" ").toLowerCase();
    let docBoost = 0;
    for (const phrase of phraseCandidates) {
      if (aliasText.includes(phrase)) docBoost += 12;
      if (doc.body.toLowerCase().includes(phrase)) docBoost += 2;
    }
    for (const token of baseTokens) {
      if (aliasText.includes(token)) docBoost += 8;
    }
    if (countOccurrences(doc.title.toLowerCase(), lowerQuery) > 0) docBoost += 10;

    const scoredSections: Array<{ section: (typeof doc.sections)[number] | null; score: number }> = [];
    for (const section of doc.sections) {
      const heading = section.heading.toLowerCase();
      const text = section.plainText.toLowerCase();
      let score = docBoost;
      for (const token of tokens) {
        if (heading.includes(token)) score += 6;
        score += Math.min(5, countOccurrences(text, token));
      }
      if (section.level === 2) score += 1;
      if (score > 0) scoredSections.push({ section, score });
    }
    if (docBoost > 0 && scoredSections.length === 0) {
      scoredSections.push({ section: null, score: docBoost });
    }
    scoredSections.sort((a, b) => b.score - a.score);
    const best = scoredSections[0];
    if (!best || best.score < 4) continue;
    const section = best.section;
    const excerptSource = section ? section.plainText : doc.summary;
    const excerptTokens = tokens.length ? tokens : baseTokens;
    const durationExcerpt = DURATION_QUESTION.test(lowerQuery)
      ? excerptAroundDuration(excerptSource, excerptTokens)
      : null;
    hits.push({
      slug: doc.slug,
      title: doc.title,
      category: doc.category,
      href: section ? `/policies/${doc.slug}#${section.slug}` : `/policies/${doc.slug}`,
      heading: section?.heading ?? null,
      excerpt: durationExcerpt ?? excerptFor(excerptSource, excerptTokens),
      score: best.score,
      updatedAt: doc.updatedAt,
    });
  }

  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return hits.slice(0, Math.max(1, Math.min(limit, 8)));
}

/** Formats retrieved policy sections into a compact prompt context block. */
export function buildPolicyContext(query: string, limit = 3): {
  context: string;
  citations: PolicySearchHit[];
} {
  const citations = searchPolicies(query, limit);
  const docs = new Map(listPolicyDocs().map((doc) => [doc.slug, doc]));
  const parts: string[] = [];
  for (const hit of citations) {
    const doc = docs.get(hit.slug);
    if (!doc) continue;
    const section = hit.heading
      ? doc.sections.find((item) => item.heading === hit.heading)
      : null;
    const text = section ? section.plainText : doc.summary;
    parts.push(`[${doc.title}${hit.heading ? ` — ${hit.heading}` : ""}] (${hit.href})\n${text.slice(0, 900)}`);
  }
  return { context: parts.join("\n\n"), citations };
}

export function policyHref(slug: string, sectionSlug?: string): string {
  return sectionSlug ? `/policies/${slug}#${sectionSlug}` : `/policies/${slug}`;
}
