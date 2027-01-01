/**
 * Approved-knowledge ingestion and retrieval contract for Grade.
 *
 * Only approved, versioned, public policy sections are admitted to the public
 * index. Private order/payment/customer records, tokens, credentials, internal
 * risk rules and policy drafts are never part of this index. Access filtering
 * happens BEFORE scoring/retrieval.
 *
 * The pipeline is: authorize/filter -> lexical BM25-style scoring -> optional
 * semantic blend (pgvector is used for catalog; policy chunks use Ollama
 * embeddings when configured, with a bounded candidate cache) -> calibrated
 * rerank -> version-conflict resolution -> bounded top-k with citations or
 * abstention. See docs/policy-audit/RAG-INGESTION-CONTRACT.md.
 */
import { createHash } from "node:crypto";
import { listPolicyDocs } from "@/lib/policies";
import { embedText } from "./embeddings";

export const KNOWLEDGE_CONTRACT_VERSION = "knowledge-v1";
export const DEFAULT_CHUNK_MAX_CHARS = 1_400;
/** Overlap tuned from the evaluation set (see RAG-INGESTION-CONTRACT.md). */
export const DEFAULT_CHUNK_OVERLAP_CHARS = 120;
export const KNOWLEDGE_MIN_SCORE = 0.2;
export const MAX_RETRIEVAL_STEPS = 2;

/** Explicit allowlist of published, customer-facing ShopGrade policies. */
export const APPROVED_PUBLIC_POLICY_SLUGS = [
  "refund",
  "cancellation",
  "returns",
  "shipping",
  "payments",
  "account",
  "privacy",
  "terms",
  "warranty",
  "cookies",
  "faq",
] as const;

const APPROVED_PUBLIC_SLUG_SET = new Set<string>(APPROVED_PUBLIC_POLICY_SLUGS);

export type KnowledgeAudience = "public" | "internal";
export type KnowledgeApprovalStatus = "approved" | "draft" | "deprecated";

export interface KnowledgeSectionInput {
  slug: string;
  heading: string;
  plainText: string;
}

export interface KnowledgeDocInput {
  slug: string;
  title: string;
  category?: string;
  aliases?: string[];
  updatedAt: string;
  docId?: string;
  version?: string;
  audience?: string;
  approvalStatus?: string;
  owner?: string;
  effectiveDate?: string;
  sourceEvidence?: string;
  citationUrl?: string;
  sections: KnowledgeSectionInput[];
}

export interface KnowledgeChunk {
  chunkId: string;
  docId: string;
  slug: string;
  title: string;
  category: string;
  sectionId: string;
  sectionHeading: string;
  part: number;
  text: string;
  audience: KnowledgeAudience;
  approvalStatus: KnowledgeApprovalStatus;
  version: string;
  effectiveDate: string;
  updatedAt: string;
  owner: string;
  provenance: string;
  citationUrl: string;
  contentHash: string;
  aliases: string[];
}

export interface AuthorizedKnowledgeFilter {
  /** True for public storefront/guest callers; internal requires ADMIN. */
  roles?: readonly string[];
  now?: Date | string;
  includeInternal?: boolean;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeAudience(value: string | undefined): KnowledgeAudience {
  return value?.trim().toLowerCase() === "internal" ? "internal" : "public";
}

function normalizeApproval(doc: KnowledgeDocInput): KnowledgeApprovalStatus {
  const explicit = (doc.approvalStatus ?? "").trim().toLowerCase();
  if (explicit === "approved" || explicit === "draft" || explicit === "deprecated") return explicit;
  // Baseline published policies on the allowlist are admitted; anything else
  // without explicit approval metadata is treated as a draft and excluded.
  return APPROVED_PUBLIC_SLUG_SET.has(doc.slug) && normalizeAudience(doc.audience) === "public"
    ? "approved"
    : "draft";
}

/** Splits a long section into overlapping windows at sentence/paragraph edges. */
export function splitSectionText(
  text: string,
  maxChars = DEFAULT_CHUNK_MAX_CHARS,
  overlapChars = DEFAULT_CHUNK_OVERLAP_CHARS,
): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const safeOverlap = Math.max(0, Math.min(overlapChars, Math.floor(maxChars / 2)));
  const parts: string[] = [];
  let start = 0;
  let guard = 0;
  while (start < clean.length && guard < 64) {
    guard += 1;
    const hardEnd = Math.min(clean.length, start + maxChars);
    let end = hardEnd;
    if (hardEnd < clean.length) {
      const boundary = Math.max(
        clean.lastIndexOf(". ", hardEnd),
        clean.lastIndexOf("? ", hardEnd),
        clean.lastIndexOf("; ", hardEnd),
        clean.lastIndexOf(" | ", hardEnd),
      );
      if (boundary > start + Math.floor(maxChars * 0.55)) end = boundary + 1;
    }
    parts.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    const nextStart = Math.max(end - safeOverlap, start + 1);
    start = Math.min(clean.length, nextStart);
  }
  return parts.filter(Boolean);
}

export function chunkPolicyDoc(
  doc: KnowledgeDocInput,
  options: { maxChars?: number; overlapChars?: number } = {},
): KnowledgeChunk[] {
  const maxChars = options.maxChars ?? DEFAULT_CHUNK_MAX_CHARS;
  const overlapChars = options.overlapChars ?? DEFAULT_CHUNK_OVERLAP_CHARS;
  const audience = normalizeAudience(doc.audience);
  const approvalStatus = normalizeApproval(doc);
  const docId = doc.docId || `SG-POL-${doc.slug.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}`;
  const version = doc.version || doc.updatedAt;
  const effectiveDate = doc.effectiveDate || doc.updatedAt;
  const baseCitation = (doc.citationUrl || `/policies/${doc.slug}`).replace(/#.*$/, "");
  const provenance = doc.sourceEvidence || `content/policies/${doc.slug}.md`;
  const owner = doc.owner || "unassigned (baseline published policy)";
  const chunks: KnowledgeChunk[] = [];
  for (const section of doc.sections) {
    const parts = splitSectionText(section.plainText, maxChars, overlapChars);
    parts.forEach((text, index) => {
      const part = index + 1;
      const chunkId = `${docId}::${section.slug}${part > 1 ? `::part-${part}` : ""}`;
      chunks.push({
        chunkId,
        docId,
        slug: doc.slug,
        title: doc.title,
        category: doc.category ?? "Policies",
        sectionId: section.slug,
        sectionHeading: section.heading,
        part,
        text,
        audience,
        approvalStatus,
        version,
        effectiveDate,
        updatedAt: doc.updatedAt,
        owner,
        provenance,
        citationUrl: `${baseCitation}#${section.slug}`,
        contentHash: sha256(
          [docId, section.slug, part, version, text].join("\n"),
        ),
        aliases: doc.aliases ?? [],
      });
    });
  }
  return chunks;
}

export function buildKnowledgeChunks(
  docs: readonly KnowledgeDocInput[],
  options: { maxChars?: number; overlapChars?: number } = {},
): KnowledgeChunk[] {
  return docs.flatMap((doc) => chunkPolicyDoc(doc, options));
}

/**
 * Role/object ACL filter applied BEFORE any scoring. Public callers only ever
 * see approved public chunks whose effective date has arrived; internal chunks
 * require an ADMIN role and an explicit internal request.
 */
export function filterAuthorizedChunks(
  chunks: readonly KnowledgeChunk[],
  filter: AuthorizedKnowledgeFilter = {},
): KnowledgeChunk[] {
  const nowIso =
    typeof filter.now === "string"
      ? filter.now.slice(0, 10)
      : (filter.now ?? new Date()).toISOString().slice(0, 10);
  const roles = new Set((filter.roles ?? []).map((role) => role.toUpperCase()));
  const canSeeInternal = filter.includeInternal === true && roles.has("ADMIN");
  return chunks.filter((chunk) => {
    if (chunk.approvalStatus !== "approved") return false;
    if (chunk.effectiveDate && chunk.effectiveDate > nowIso) return false;
    if (chunk.audience === "public") return true;
    return chunk.audience === "internal" && canSeeInternal;
  });
}

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for",
  "from", "how", "i", "if", "in", "is", "it", "me", "my", "of", "on", "or",
  "please", "policy", "policies", "shopgrade", "tell", "that", "the", "their",
  "there", "this", "to", "what", "when", "where", "which", "who", "why", "will",
  "with", "you", "your", "about", "have", "has", "much", "many", "long", "get",
  "need", "should", "would", "could", "does", "did", "was", "were", "been",
]);

const SYNONYM_RULES: { phrase: string; expansions: string[] }[] = [
  { phrase: "money back", expansions: ["refund"] },
  { phrase: "paisa wapas", expansions: ["refund"] },
  { phrase: "paisa", expansions: ["refund money"] },
  { phrase: "wapas", expansions: ["refund return"] },
  { phrase: "refund", expansions: ["money back", "return", "timeline days"] },
  { phrase: "refunds", expansions: ["refund", "timeline days"] },
  { phrase: "return", expansions: ["returns", "exchange", "refund"] },
  { phrase: "returns", expansions: ["return", "exchange", "refund"] },
  { phrase: "exchange", expansions: ["returns", "exchange", "size"] },
  { phrase: "replace", expansions: ["returns", "replacement", "warranty"] },
  { phrase: "replacement", expansions: ["returns", "replacement", "warranty"] },
  { phrase: "cancel", expansions: ["cancellation", "cancel"] },
  { phrase: "cancellation", expansions: ["cancellation", "cancel"] },
  { phrase: "cancelled", expansions: ["cancellation"] },
  { phrase: "delivery", expansions: ["shipping", "delivery", "timeline days"] },
  { phrase: "shipping", expansions: ["shipping", "delivery", "timeline days"] },
  { phrase: "ship", expansions: ["shipping"] },
  { phrase: "track", expansions: ["shipping", "tracking", "order"] },
  { phrase: "tracking", expansions: ["shipping", "tracking"] },
  { phrase: "pincode", expansions: ["shipping", "serviceable"] },
  { phrase: "courier", expansions: ["shipping"] },
  { phrase: "cod", expansions: ["payments", "cash on delivery"] },
  { phrase: "cash on delivery", expansions: ["payments", "cod"] },
  { phrase: "upi", expansions: ["payments", "upi", "razorpay"] },
  { phrase: "razorpay", expansions: ["payments", "razorpay", "upi"] },
  { phrase: "stripe", expansions: ["payments", "stripe", "card"] },
  { phrase: "card", expansions: ["payments", "card"] },
  { phrase: "payment", expansions: ["payments"] },
  { phrase: "payments", expansions: ["payments"] },
  { phrase: "pay", expansions: ["payments"] },
  { phrase: "password", expansions: ["account", "password", "reset"] },
  { phrase: "login", expansions: ["account", "password", "google"] },
  { phrase: "account", expansions: ["account"] },
  { phrase: "verify", expansions: ["account", "verification", "email"] },
  { phrase: "verification", expansions: ["account", "email verification"] },
  { phrase: "delete", expansions: ["account", "deletion"] },
  { phrase: "privacy", expansions: ["privacy", "data"] },
  { phrase: "data", expansions: ["privacy", "data"] },
  { phrase: "cookies", expansions: ["cookies", "cookie"] },
  { phrase: "cookie", expansions: ["cookies", "cookie"] },
  { phrase: "warranty", expansions: ["warranty", "guarantee", "defective", "claim"] },
  { phrase: "guarantee", expansions: ["warranty"] },
  { phrase: "defective", expansions: ["warranty", "returns", "damaged"] },
  { phrase: "timeline", expansions: ["timeline", "days", "business days"] },
  { phrase: "days", expansions: ["timeline", "business days"] },
  { phrase: "kitne din", expansions: ["timeline days"] },
  { phrase: "kitne", expansions: ["timeline days"] },
  { phrase: "kab", expansions: ["timeline days"] },
  { phrase: "milega", expansions: ["timeline days"] },
  { phrase: "terms", expansions: ["terms"] },
  { phrase: "faq", expansions: ["faq"] },
  { phrase: "support", expansions: ["faq", "contact", "email"] },
  { phrase: "contact", expansions: ["faq", "support", "email"] },
  { phrase: "damaged", expansions: ["returns", "damaged", "wrong"] },
  { phrase: "wrong", expansions: ["returns", "wrong", "missing"] },
  { phrase: "missing", expansions: ["returns", "missing", "wrong"] },
  { phrase: "pickup", expansions: ["refund", "pickup fee", "deducted"] },
  { phrase: "fee", expansions: ["refund", "fee", "deducted"] },
];

const DURATION_QUESTION =
  /\b(?:how\s+long|how\s+soon|how\s+many\s+(?:days?|hours?|weeks?)|timeline|when\s+(?:will|do|does|can|should|are|is)|kab|kitne\s+din)\b/i;

const PERIOD_QUESTION = /\b(?:window|period|valid|last|how\s+many|deadline|time\s+limit)\b/i;
const PERIOD_EXPRESSION =
  /\b(?:\d+(?:\s*[–—-]\s*\d+)?|one|two|three|four|five|six|seven|ten|twelve|fourteen|thirty|forty[- ]?eight)\s*\+?\s*(?:business\s+|working\s+|calendar\s+)?(?:day|hour|week|month|year)s?\b/i;
const NEGATED_LIST_QUESTION =
  /\b(?:not\s+available|not\s+returnable|non[- ]?returnable|cannot\s+be\s+returned|can['’]t\s+be\s+returned|which\s+items?\s+cannot|what\s+items?\s+cannot)\b/i;
const POSITIVE_LIST_QUESTION = /\bwhich\s+items?\s+can\s+be\s+returned\b/i;

function intentBoost(
  query: string,
  headingText: string,
  bodyText: string,
): number {
  let boost = 0;
  if (DURATION_QUESTION.test(query) || PERIOD_QUESTION.test(query)) {
    if (PERIOD_EXPRESSION.test(headingText)) boost += 3.2;
    if (PERIOD_EXPRESSION.test(bodyText)) boost += 2.4;
    if (/\b(?:timelines?|window|dispatch|delivery|validity|duration)\b/.test(headingText)) {
      boost += 1.4;
    }
  }
  if (NEGATED_LIST_QUESTION.test(query)) {
    if (/\b(?:cannot\s+be\s+returned|not\s+returnable|not\s+available)\b/.test(headingText)) {
      boost += 4.5;
    }
    if (/\b(?:not\s+returnable|not\s+available|cannot\s+be\s+returned)\b/.test(bodyText)) {
      boost += 1.2;
    }
  } else if (POSITIVE_LIST_QUESTION.test(query)) {
    if (/\bwhich\s+items?\s+can\s+be\s+returned\b/.test(headingText)) boost += 4.5;
  }
  if (
    /\b(?:accept|accepted|which\s+payments?|payment\s+methods?|modes?\s+of\s+payment)\b/.test(query) &&
    /\baccepted\s+payment\s+methods\b/.test(headingText)
  ) {
    boost += 3.2;
  }
  if (
    /\b(?:fee|fees|charge|charges|cost|how\s+much)\b/.test(query) &&
    /\b(?:fees?|charges?)\b/.test(headingText)
  ) {
    boost += 2.6;
  }
  if (/\b(?:damaged|defective|wrong|missing|broken|faulty)\b/.test(query)) {
    if (/\b(?:damaged|defective|wrong|missing)\b/.test(headingText)) boost += 2.6;
    if (
      /\b(?:return|returns|exchange|replace|replacement)\b/.test(query) &&
      /\breturns?\b/.test(headingText)
    ) {
      boost += 1.6;
    }
  }
  return boost;
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function expandQuery(baseTokens: string[], lowerQuery: string): { token: string; weight: number }[] {
  const weights = new Map<string, number>();
  for (const token of baseTokens) weights.set(token, 1);
  for (const rule of SYNONYM_RULES) {
    const matched = rule.phrase.includes(" ")
      ? lowerQuery.includes(rule.phrase)
      : baseTokens.includes(rule.phrase);
    if (!matched) continue;
    for (const expansion of rule.expansions) {
      for (const token of tokenize(expansion)) {
        if (!weights.has(token)) weights.set(token, 0.45);
      }
      if (expansion.includes(" ")) {
        const phrase = expansion.toLowerCase();
        if (!weights.has(phrase)) weights.set(phrase, 0.6);
      }
    }
  }
  return [...weights.entries()].map(([token, weight]) => ({ token, weight }));
}

interface ScoredChunk {
  chunk: KnowledgeChunk;
  score: number;
  lexicalScore: number;
  semanticScore: number | null;
  matchedBaseTokens: string[];
}

function textContainsPhrase(haystack: string, phrase: string): boolean {
  return haystack.includes(phrase);
}

interface PreparedLexicalChunk {
  headingText: string;
  bodyText: string;
  headingTokens: Set<string>;
  titleTokens: Set<string>;
  bodyCounts: Map<string, number>;
}

const lexicalChunkCache = new Map<string, { signature: string; prepared: PreparedLexicalChunk }>();
const MAX_LEXICAL_CHUNKS = 384;

function prepareLexicalChunk(chunk: KnowledgeChunk): PreparedLexicalChunk {
  const signature = JSON.stringify([chunk.title, chunk.sectionHeading, chunk.aliases, chunk.text]);
  const cached = chunk.audience === "public" ? lexicalChunkCache.get(chunk.contentHash) : undefined;
  if (cached?.signature === signature) return cached.prepared;
  const headingText = `${chunk.title} ${chunk.sectionHeading} ${chunk.aliases.join(" ")}`.toLowerCase();
  const bodyText = chunk.text.toLowerCase();
  const headingTokens = new Set(tokenize(headingText));
  const titleTokens = new Set(tokenize(`${chunk.title} ${chunk.aliases.join(" ")}`.toLowerCase()));
  const bodyCounts = new Map<string, number>();
  for (const token of tokenize(bodyText)) bodyCounts.set(token, (bodyCounts.get(token) ?? 0) + 1);
  const prepared = { headingText, bodyText, headingTokens, titleTokens, bodyCounts };
  if (chunk.audience === "public") {
    if (lexicalChunkCache.size >= MAX_LEXICAL_CHUNKS) {
      const oldest = lexicalChunkCache.keys().next().value;
      if (oldest !== undefined) lexicalChunkCache.delete(oldest);
    }
    lexicalChunkCache.set(chunk.contentHash, { signature, prepared });
  }
  return prepared;
}

function retrieveSingle(
  authorized: readonly KnowledgeChunk[],
  query: string,
  options: {
    maxCandidates: number;
    limit: number;
    threshold: number;
    semanticScores?: Record<string, number>;
  },
): { hits: ScoredChunk[]; candidateCount: number } {
  const lowerQuery = query.toLowerCase().replace(/\s+/g, " ").trim();
  const baseTokens = tokenize(lowerQuery);
  if (baseTokens.length === 0) return { hits: [], candidateCount: 0 };
  const weighted = expandQuery(baseTokens, lowerQuery);

  const prepared = authorized.map((chunk) => ({ chunk, ...prepareLexicalChunk(chunk) }));
  const documentFrequency = new Map<string, number>();
  for (const { token } of weighted) {
    if (token.includes(" ")) continue;
    let frequency = 0;
    for (const entry of prepared) {
      if (entry.headingTokens.has(token) || entry.bodyCounts.has(token)) frequency += 1;
    }
    documentFrequency.set(token, frequency);
  }
  const total = Math.max(1, prepared.length);
  const idf = (token: string): number => {
    const df = documentFrequency.get(token) ?? 0;
    if (df === 0) return 0;
    return Math.min(4, 0.3 + Math.log(1 + total / (1 + df)));
  };

  const scored: ScoredChunk[] = [];
  for (const entry of prepared) {
    let raw = 0;
    const matchedBase: string[] = [];
    for (const { token, weight } of weighted) {
      let contribution = 0;
      if (token.includes(" ")) {
        const phraseBoost =
          (textContainsPhrase(entry.headingText, token) ? 3.2 : 0) +
          (textContainsPhrase(entry.bodyText, token) ? 1.6 : 0);
        contribution += phraseBoost * weight;
      } else {
        const w = idf(token) * weight;
        if (entry.headingTokens.has(token)) contribution += 4.2 * w;
        if (entry.titleTokens.has(token)) contribution += 1.8 * w;
        const tf = entry.bodyCounts.get(token) ?? 0;
        if (tf > 0) contribution += (1 + Math.log(Math.min(tf, 4))) * 1.35 * w;
      }
      if (contribution > 0) {
        raw += contribution;
        if (weight === 1) matchedBase.push(token);
      }
    }
    if (raw <= 0) continue;
    const headingHit = baseTokens.some((token) => entry.headingTokens.has(token));
    const hasEvidence =
      matchedBase.length >= 2 ||
      (matchedBase.length === 1 && (headingHit || idf(matchedBase[0]!) >= 1.5));
    if (!hasEvidence) continue;
    raw += intentBoost(lowerQuery, entry.headingText, entry.bodyText);
    const semantic = options.semanticScores?.[entry.chunk.chunkId];
    const lexicalScore = raw / (raw + 4);
    const semanticScore = typeof semantic === "number" && Number.isFinite(semantic) ? semantic : null;
    let score = lexicalScore;
    if (semanticScore !== null && (raw > 0 || semanticScore >= 0.82)) {
      score = 0.65 * lexicalScore + 0.35 * ((semanticScore + 1) / 2);
    }
    if (score > 0) {
      scored.push({
        chunk: entry.chunk,
        score,
        lexicalScore,
        semanticScore,
        matchedBaseTokens: [...new Set(matchedBase)],
      });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.matchedBaseTokens.length - a.matchedBaseTokens.length ||
      a.chunk.citationUrl.localeCompare(b.chunk.citationUrl),
  );
  const candidateCount = scored.length;
  const hits = scored
    .filter((hit) => hit.score >= options.threshold)
    .slice(0, Math.max(options.limit, options.maxCandidates));
  return { hits, candidateCount };
}

/** Splits a complex in-domain question into at most two retrieval steps. */
export function splitQuerySteps(query: string, maxSteps = MAX_RETRIEVAL_STEPS): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const aspectPatterns = [
    /\b(?:refund|refunds|money back|paisa)\b/i,
    /\b(?:return|returns|exchange|replace)\b/i,
    /\b(?:shipping|delivery|deliver|courier|tracking|pincode)\b/i,
    /\b(?:payment|payments|upi|cod|cash on delivery|card|stripe|razorpay)\b/i,
    /\b(?:cancel|cancellation)\b/i,
    /\b(?:warranty|guarantee|repair)\b/i,
    /\b(?:account|password|login|verify|delete)\b/i,
    /\b(?:privacy|cookies?|data)\b/i,
    /\b(?:support|contact|faq)\b/i,
  ];
  const aspects = aspectPatterns.filter((pattern) => pattern.test(trimmed)).length;
  if (aspects < 2) return [trimmed];
  const segments = trimmed
    .split(/\s*(?:\?|;|\band\s+also\b|\band\b|\balso\b|\bplus\b|\baur\b)\s*/i)
    .map((part) => part.replace(/^[,\s]+|[?.,\s]+$/g, "").trim())
    .filter((part) => tokenize(part).length >= 2);
  const bounded = segments.slice(0, Math.max(1, maxSteps));
  return bounded.length > 1 ? bounded : [trimmed];
}

/** Resolves multiple approved versions of the same section; ties conflict. */
export function resolveVersionConflicts(
  hits: readonly ScoredChunk[],
): { conflict: boolean; hits: ScoredChunk[] } {
  // Keyed by stable chunk id (document + section + part): chunks of the same
  // long section are not versions of each other, while two versions of the
  // same section share an id and are resolved here.
  const groups = new Map<string, ScoredChunk[]>();
  for (const hit of hits) {
    const key = hit.chunk.chunkId;
    const list = groups.get(key) ?? [];
    list.push(hit);
    groups.set(key, list);
  }
  const resolved: ScoredChunk[] = [];
  for (const group of groups.values()) {
    const distinctHashes = new Set(group.map((hit) => hit.chunk.contentHash));
    if (distinctHashes.size <= 1) {
      resolved.push(group[0]!);
      continue;
    }
    const latestDate = group
      .map((hit) => hit.chunk.effectiveDate || hit.chunk.updatedAt)
      .sort()
      .at(-1);
    const latest = group.filter(
      (hit) => (hit.chunk.effectiveDate || hit.chunk.updatedAt) === latestDate,
    );
    const latestHashes = new Set(latest.map((hit) => hit.chunk.contentHash));
    if (latestHashes.size > 1) return { conflict: true, hits: [] };
    resolved.push(latest[0]!);
  }
  resolved.sort((a, b) => b.score - a.score || a.chunk.citationUrl.localeCompare(b.chunk.citationUrl));
  return { conflict: false, hits: resolved };
}

export interface KnowledgeHit {
  chunk: KnowledgeChunk;
  score: number;
  lexicalScore: number;
  semanticScore: number | null;
  matchedTokens: string[];
}

export interface KnowledgeRetrievalResult {
  query: string;
  hits: KnowledgeHit[];
  abstained: boolean;
  reason: "no_results" | "low_confidence" | "version_conflict" | null;
  steps: string[];
  backend: "lexical" | "hybrid";
  indexVersion: string;
  candidateCount: number;
  contractVersion: string;
}

function toHit(entry: ScoredChunk): KnowledgeHit {
  return {
    chunk: entry.chunk,
    score: Math.round(entry.score * 10_000) / 10_000,
    lexicalScore: Math.round(entry.lexicalScore * 10_000) / 10_000,
    semanticScore: entry.semanticScore,
    matchedTokens: entry.matchedBaseTokens,
  };
}

export function knowledgeIndexVersion(chunks: readonly KnowledgeChunk[]): string {
  const signature = chunks
    .map((chunk) => `${chunk.chunkId}:${chunk.contentHash}`)
    .sort()
    .join("|");
  return sha256(signature).slice(0, 16);
}

/** Version-scoped cache key for public knowledge results (never account-scoped). */
export function knowledgeCacheKey(
  query: string,
  indexVersion: string,
  scope: "public" | "internal" = "public",
): string {
  return `knowledge:${KNOWLEDGE_CONTRACT_VERSION}:${scope}:${indexVersion}:${sha256(query.trim().toLowerCase()).slice(0, 24)}`;
}

/**
 * Pure retrieval entry point used by tests and callers with a pre-built chunk
 * set. Authorization filtering always runs before scoring.
 */
export function retrieveKnowledge(
  chunks: readonly KnowledgeChunk[],
  query: string,
  options: {
    limit?: number;
    roles?: readonly string[];
    now?: Date | string;
    includeInternal?: boolean;
    semanticScores?: Record<string, number>;
    threshold?: number;
    maxCandidates?: number;
    maxSteps?: number;
  } = {},
): KnowledgeRetrievalResult {
  const limit = Math.max(1, Math.min(options.limit ?? 3, 5));
  const maxCandidates = Math.max(limit, Math.min(options.maxCandidates ?? 40, 60));
  const threshold = options.threshold ?? KNOWLEDGE_MIN_SCORE;
  const indexVersion = knowledgeIndexVersion(chunks);
  const authorized = filterAuthorizedChunks(chunks, {
    roles: options.roles,
    now: options.now,
    includeInternal: options.includeInternal,
  });
  const steps = splitQuerySteps(query, options.maxSteps ?? MAX_RETRIEVAL_STEPS).slice(0, 3);
  if (authorized.length === 0) {
    return {
      query,
      hits: [],
      abstained: true,
      reason: "no_results",
      steps,
      backend: "lexical",
      indexVersion,
      candidateCount: 0,
      contractVersion: KNOWLEDGE_CONTRACT_VERSION,
    };
  }

  const perStep = steps.map((step) =>
    retrieveSingle(authorized, step, {
      maxCandidates,
      limit,
      threshold,
      semanticScores: options.semanticScores,
    }),
  );
  let candidateCount = perStep.reduce((sum, result) => sum + result.candidateCount, 0);

  // Merge multi-step results: keep the best hit from each step, then fill by
  // score. Different versions of the same section stay distinct here so the
  // version-conflict resolver can see them (the hash disambiguates).
  const hitKey = (chunk: KnowledgeChunk): string => `${chunk.chunkId}::${chunk.contentHash}`;
  const merged = new Map<string, ScoredChunk>();
  for (const result of perStep) {
    const best = result.hits[0];
    if (best) merged.set(hitKey(best.chunk), best);
  }
  const allSorted = perStep
    .flatMap((result) => result.hits)
    .sort((a, b) => b.score - a.score || a.chunk.citationUrl.localeCompare(b.chunk.citationUrl));
  for (const hit of allSorted) {
    if (merged.size >= maxCandidates) break;
    const key = hitKey(hit.chunk);
    if (!merged.has(key)) merged.set(key, hit);
  }
  // Keep the best hit from each step (step coverage), then fill by score.
  const selected: ScoredChunk[] = [];
  const selectedKeys = new Set<string>();
  for (const result of perStep) {
    const best = result.hits[0];
    if (best && selected.length < limit && !selectedKeys.has(hitKey(best.chunk))) {
      selected.push(best);
      selectedKeys.add(hitKey(best.chunk));
    }
  }
  for (const hit of [...merged.values()].sort(
    (a, b) => b.score - a.score || a.chunk.citationUrl.localeCompare(b.chunk.citationUrl),
  )) {
    if (selected.length >= maxCandidates) break;
    const key = hitKey(hit.chunk);
    if (!selectedKeys.has(key)) {
      selected.push(hit);
      selectedKeys.add(key);
    }
  }

  const resolved = resolveVersionConflicts(selected);
  if (resolved.conflict) {
    return {
      query,
      hits: [],
      abstained: true,
      reason: "version_conflict",
      steps,
      backend: options.semanticScores ? "hybrid" : "lexical",
      indexVersion,
      candidateCount,
      contractVersion: KNOWLEDGE_CONTRACT_VERSION,
    };
  }
  // Preserve multi-step coverage: each step's best surviving hit is ranked
  // first, then the remaining resolved hits by score.
  const orderedHits: ScoredChunk[] = [];
  for (const stepResult of perStep) {
    const best = stepResult.hits[0];
    if (!best) continue;
    const match = resolved.hits.find(
      (hit) =>
        hit.chunk.chunkId === best.chunk.chunkId &&
        hit.chunk.contentHash === best.chunk.contentHash,
    );
    if (match && !orderedHits.includes(match)) orderedHits.push(match);
  }
  for (const hit of resolved.hits) {
    if (!orderedHits.includes(hit)) orderedHits.push(hit);
  }
  const finalHits = orderedHits.slice(0, limit);
  const backend = finalHits.some((hit) => hit.semanticScore !== null) ? "hybrid" : "lexical";
  if (finalHits.length === 0) {
    return {
      query,
      hits: [],
      abstained: true,
      reason: "no_results",
      steps,
      backend,
      indexVersion,
      candidateCount,
      contractVersion: KNOWLEDGE_CONTRACT_VERSION,
    };
  }
  candidateCount = Math.max(candidateCount, finalHits.length);
  return {
    query,
    hits: finalHits.map(toHit),
    abstained: false,
    reason: null,
    steps,
    backend,
    indexVersion,
    candidateCount,
    contractVersion: KNOWLEDGE_CONTRACT_VERSION,
  };
}

function docToKnowledgeInput(doc: ReturnType<typeof listPolicyDocs>[number]): KnowledgeDocInput {
  return {
    slug: doc.slug,
    title: doc.title,
    category: doc.category,
    aliases: doc.aliases,
    updatedAt: doc.updatedAt,
    docId: doc.docId,
    version: doc.version,
    audience: doc.audience,
    approvalStatus: doc.approvalStatus,
    owner: doc.owner,
    effectiveDate: doc.effectiveDate,
    sourceEvidence: doc.sourceEvidence,
    citationUrl: doc.citationUrl,
    sections: doc.sections.map((section) => ({
      slug: section.slug,
      heading: section.heading,
      plainText: section.plainText,
    })),
  };
}

interface KnowledgeIndexCache {
  version: string;
  chunks: KnowledgeChunk[];
}

let indexCache: KnowledgeIndexCache | null = null;

export function loadApprovedKnowledgeChunks(
  options: { maxChars?: number; overlapChars?: number } = {},
): KnowledgeChunk[] {
  const docs = listPolicyDocs().map(docToKnowledgeInput);
  const chunks = buildKnowledgeChunks(docs, options);
  indexCache = { version: knowledgeIndexVersion(chunks), chunks };
  return chunks;
}

export function clearKnowledgeIndexCache(): void {
  indexCache = null;
  lexicalChunkCache.clear();
  policySemanticCache.clear();
  semanticDisabledUntil = 0;
}

export function getKnowledgeIndexVersion(): string {
  if (!indexCache) loadApprovedKnowledgeChunks();
  return indexCache!.version;
}

const policySemanticCache = new Map<string, number[]>();
let semanticDisabledUntil = 0;
const SEMANTIC_CANDIDATE_LIMIT = 8;

function cosineSimilarity(a: readonly number[], b: readonly number[]): number | null {
  if (a.length === 0 || a.length !== b.length) return null;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const x = a[index]!;
    const y = b[index]!;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return null;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function semanticScoresFor(
  query: string,
  chunks: readonly KnowledgeChunk[],
): Promise<Record<string, number> | null> {
  if (!process.env.OLLAMA_BASE_URL || Date.now() < semanticDisabledUntil) return null;
  const queryVector = await embedText(query);
  if (!queryVector) {
    semanticDisabledUntil = Date.now() + 60_000;
    return null;
  }
  const scores: Record<string, number> = {};
  for (const chunk of chunks.slice(0, SEMANTIC_CANDIDATE_LIMIT)) {
    const key = `${chunk.contentHash}`;
    let vector = policySemanticCache.get(key);
    if (!vector) {
      const embedded = await embedText(`${chunk.title} — ${chunk.sectionHeading}\n${chunk.text}`);
      if (!embedded) {
        semanticDisabledUntil = Date.now() + 60_000;
        return Object.keys(scores).length > 0 ? scores : null;
      }
      vector = embedded;
      if (policySemanticCache.size < 500) policySemanticCache.set(key, vector);
    }
    const similarity = cosineSimilarity(queryVector, vector);
    if (similarity !== null) scores[chunk.chunkId] = similarity;
  }
  return Object.keys(scores).length > 0 ? scores : null;
}

/**
 * Approved-knowledge retrieval against the on-disk policy library. Hybrid
 * semantic reranking is attempted only for a bounded candidate set when
 * OLLAMA_BASE_URL is configured; any failure falls back to lexical results.
 */
export async function searchApprovedKnowledge(
  query: string,
  options: {
    limit?: number;
    roles?: readonly string[];
    now?: Date | string;
    includeInternal?: boolean;
    useSemantic?: boolean;
    maxSteps?: number;
    threshold?: number;
  } = {},
): Promise<KnowledgeRetrievalResult> {
  const chunks = loadApprovedKnowledgeChunks();
  const lexical = retrieveKnowledge(chunks, query, options);
  if (options.useSemantic === false) return lexical;
  // Only rerank the lexical candidate set, and only when they exist for a
  // public (non-private) query.
  const candidates = lexical.hits.length > 0 ? lexical.hits.map((hit) => hit.chunk) : [];
  if (candidates.length === 0) return lexical;
  try {
    const semanticScores = await semanticScoresFor(query, candidates);
    if (!semanticScores) return lexical;
    const hybrid = retrieveKnowledge(chunks, query, { ...options, semanticScores });
    return hybrid.hits.length > 0 ? hybrid : lexical;
  } catch {
    return lexical;
  }
}

const DURATION_PATTERN =
  /\b(?:within\s+|up\s+to\s+|in\s+|after\s+|takes?\s+)?\d+(?:\s*[–-]\s*\d+)?\s*(?:business\s+|working\s+)?(?:days?|hours?|minutes?)\b/gi;

function excerptForChunk(text: string, query: string, maxLength = 900): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  if (!DURATION_QUESTION.test(query)) return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
  const matches = [...clean.matchAll(DURATION_PATTERN)];
  if (matches.length === 0) return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
  let bestStart = 0;
  let bestCount = -1;
  const windowSize = Math.min(Math.max(1, maxLength - 2), clean.length);
  for (let start = 0; start <= Math.max(0, clean.length - windowSize); start += 24) {
    const end = start + windowSize;
    const count = matches.filter(
      (match) => match.index !== undefined && match.index >= start && match.index < end,
    ).length;
    if (count > bestCount) {
      bestCount = count;
      bestStart = start;
    }
  }
  const slice = clean.slice(bestStart, bestStart + windowSize).trim();
  return `${bestStart > 0 ? "…" : ""}${slice}${bestStart + windowSize < clean.length ? "…" : ""}`;
}

/** Bounded, query-focused excerpt for a retrieved citation (max 280 chars). */
export function excerptForKnowledgeHit(hit: KnowledgeHit, query: string, maxLength = 280): string {
  const text = hit.chunk.text.replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  if (DURATION_QUESTION.test(query)) {
    const clean = text;
    const matches = [...clean.matchAll(DURATION_PATTERN)];
    if (matches.length > 0) {
      let bestStart = 0;
      let bestCount = -1;
      const windowSize = Math.min(Math.max(1, maxLength - 2), clean.length);
      for (let start = 0; start <= Math.max(0, clean.length - windowSize); start += 24) {
        const end = start + windowSize;
        const count = matches.filter(
          (match) => match.index !== undefined && match.index >= start && match.index < end,
        ).length;
        if (count > bestCount) {
          bestCount = count;
          bestStart = start;
        }
      }
      const slice = clean.slice(bestStart, bestStart + windowSize).trim();
      return `${bestStart > 0 ? "…" : ""}${slice}${bestStart + windowSize < clean.length ? "…" : ""}`;
    }
  }
  // Keep the head of the section unless a later window contains a contiguous
  // query phrase (for example "cash on delivery" deeper in a fee table), so
  // tables surface the relevant row without drifting away from the lead.
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 2);
  const phrases: string[] = [];
  for (let size = 2; size <= 3; size += 1) {
    for (let index = 0; index + size <= words.length; index += 1) {
      phrases.push(words.slice(index, index + size).join(" "));
    }
  }
  if (phrases.length > 0 && text.length > maxLength) {
    const windowSize = Math.min(Math.max(1, maxLength - 2), text.length);
    const countPhrases = (start: number): number => {
      const windowText = text.slice(start, start + windowSize).toLowerCase();
      return phrases.reduce((count, phrase) => count + (windowText.includes(phrase) ? 1 : 0), 0);
    };
    const headCount = countPhrases(0);
    let bestStart = 0;
    let bestCount = headCount;
    for (let start = 16; start <= text.length - windowSize; start += 16) {
      const count = countPhrases(start);
      if (count > bestCount) {
        bestCount = count;
        bestStart = start;
      }
    }
    if (bestStart > 0 && bestCount > headCount) {
      const sliceText = text.slice(bestStart, bestStart + windowSize).trim();
      return `…${sliceText}${bestStart + windowSize < text.length ? "…" : ""}`;
    }
  }
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

export interface KnowledgeContext {
  context: string;
  citations: KnowledgeHit[];
  abstained: boolean;
  reason: KnowledgeRetrievalResult["reason"];
  retrieval: KnowledgeRetrievalResult;
}

export function buildKnowledgeContextFromResult(
  result: KnowledgeRetrievalResult,
  query: string,
): KnowledgeContext {
  const parts = result.hits.map((hit) => {
    const chunk = hit.chunk;
    const excerpt = excerptForChunk(chunk.text, query);
    return [
      `[${chunk.docId} v${chunk.version} | ${chunk.title} — ${chunk.sectionHeading}]`,
      `(citation: ${chunk.citationUrl}; audience: ${chunk.audience}; effective: ${chunk.effectiveDate}; hash: ${chunk.contentHash.slice(0, 12)}; source: ${chunk.provenance})`,
      excerpt,
    ].join("\n");
  });
  return {
    context: parts.join("\n\n"),
    citations: result.hits,
    abstained: result.abstained,
    reason: result.reason,
    retrieval: result,
  };
}

export async function buildApprovedKnowledgeContext(
  query: string,
  options: Parameters<typeof searchApprovedKnowledge>[1] = {},
): Promise<KnowledgeContext> {
  const result = await searchApprovedKnowledge(query, options);
  return buildKnowledgeContextFromResult(result, query);
}
