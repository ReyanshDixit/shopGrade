import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { explicitProductNameConstraint } from "@/lib/search/product-intent";
import { decimalToMinor } from "@/lib/money";
import {
  cardInclude,
  toProductCard,
  type ProductCardDto,
} from "@/lib/services/product-service";
import {
  parseCatalogQuery,
  parseFashionQuery,
  type FashionQueryIntent,
} from "@/lib/search/fashion-query";
import {
  DEFAULT_EMBED_MODEL,
  embedText,
  embeddingToSqlLiteral,
} from "@/lib/ai/grade/embeddings";

export interface HybridSearchInput {
  query: string;
  /** Restrict to category slugs (already expanded to descendants). */
  categorySlugs?: string[];
  brand?: string;
  tag?: string;
  minPriceMinor?: number;
  maxPriceMinor?: number;
  limit?: number;
  offset?: number;
  inStockOnly?: boolean;
  embeddingOptions?: { fetchImpl?: typeof fetch; baseUrl?: string; model?: string; timeoutMs?: number };
}

export interface HybridHit {
  product: ProductCardDto;
  score: number;
  textScore: number;
  vectorScore: number;
}

export interface HybridSearchResult {
  hits: HybridHit[];
  total: number;
  intent: FashionQueryIntent;
  embeddingUsed: boolean;
  backend: "hybrid" | "lexical";
  tookMs: number;
}

interface RankedRow {
  id: string;
  score: number;
  textScore: number;
  vectorScore: number;
}

function buildWhere(
  input: HybridSearchInput,
  intent: FashionQueryIntent,
  ids?: string[],
): Prisma.ProductWhereInput {
  const slugs = input.categorySlugs ?? (intent.categorySlugs.length > 0 ? intent.categorySlugs : undefined);
  const where: Prisma.ProductWhereInput = { status: "ACTIVE" };
  if (slugs && slugs.length > 0) where.category = { slug: { in: slugs } };
  if (input.brand) where.brand = input.brand;
  if (input.tag) where.tags = { has: input.tag };
  if (input.minPriceMinor !== undefined || input.maxPriceMinor !== undefined) {
    where.basePrice = {
      ...(input.minPriceMinor !== undefined ? { gte: input.minPriceMinor / 100 } : {}),
      ...(input.maxPriceMinor !== undefined ? { lte: input.maxPriceMinor / 100 } : {}),
    };
  }
  if (ids) where.id = { in: ids };
  const constraint = explicitProductNameConstraint(input.query);
  if (constraint) {
    where.AND = [
      ...constraint.allOf.map((part) => ({ name: { contains: part, mode: "insensitive" as const } })),
      ...(constraint.anyOf.length ? [{ OR: constraint.anyOf.map((part) => ({ name: { contains: part, mode: "insensitive" as const } })) }] : []),
      ...constraint.noneOf.map((part) => ({ NOT: { name: { contains: part, mode: "insensitive" as const } } })),
    ];
  }
  return where;
}

function lexicalScore(
  product: {
    name: string;
    brand: string;
    description: string;
    tags: string[];
    specs: Prisma.JsonValue | null;
  },
  tokens: string[],
  wantsWarm: boolean,
): number {
  if (tokens.length === 0) return 0;
  const name = product.name.toLowerCase();
  const brand = product.brand.toLowerCase();
  const description = product.description.toLowerCase();
  const tags = product.tags.join(" ").toLowerCase();
  const specs = product.specs ? JSON.stringify(product.specs).toLowerCase() : "";
  const haystack = `${name} ${brand} ${description} ${tags} ${specs}`;
  let score = 0;
  for (const token of tokens) {
    const variants = [token, token.endsWith("s") ? token.slice(0, -1) : `${token}s`];
    const matched = variants.some((variant) => variant.length >= 2 && haystack.includes(variant));
    if (!matched) continue;
    score += 1;
    if (variants.some((variant) => name.includes(variant))) score += 1.5;
    if (variants.some((variant) => tags.includes(variant))) score += 0.5;
  }
  if (wantsWarm && /\b(warm|winter|fleece|thermal)\b/.test(haystack)) score += 0.75;
  return score / (tokens.length + 1);
}

/** BM25/full-text + pgvector cosine similarity ranking (weighted RRF-like blend). */
async function hybridRank(input: HybridSearchInput, intent: FashionQueryIntent): Promise<{
  rows: RankedRow[];
  embeddingUsed: boolean;
}> {
  const limit = Math.max(1, Math.min(60, input.limit ?? 12));
  const offset = Math.max(0, input.offset ?? 0);
  const slugs = input.categorySlugs ?? (intent.categorySlugs.length > 0 ? intent.categorySlugs : undefined);
  const tokens = intent.tokens;
  const queryText = tokens.length > 0 ? tokens.join(" ") : input.query.trim();

  let vector: number[] | null = null;
  if (queryText || intent.isScoped) {
    vector = await embedText(input.query.trim() || queryText, input.embeddingOptions);
  }

  if (vector) {
    const model = input.embeddingOptions?.model ?? getEnv().OLLAMA_EMBED_MODEL ?? DEFAULT_EMBED_MODEL;
    const literal = embeddingToSqlLiteral(vector);
    const filters: Prisma.Sql[] = [Prisma.sql`p."status" = 'ACTIVE'`];
    if (slugs && slugs.length > 0) {
      filters.push(Prisma.sql`c."slug" IN (${Prisma.join(slugs)})`);
    }
    if (input.brand) filters.push(Prisma.sql`p."brand" = ${input.brand}`);
    if (input.tag) filters.push(Prisma.sql`${input.tag} = ANY(p."tags")`);
    if (input.minPriceMinor !== undefined) filters.push(Prisma.sql`p."basePrice" >= ${input.minPriceMinor / 100}`);
    if (input.maxPriceMinor !== undefined) filters.push(Prisma.sql`p."basePrice" <= ${input.maxPriceMinor / 100}`);
    const constraint = explicitProductNameConstraint(input.query);
    if (constraint) {
      for (const part of constraint.allOf) filters.push(Prisma.sql`p."name" ILIKE ${`%${part}%`}`);
      if (constraint.anyOf.length) filters.push(Prisma.sql`(${Prisma.join(constraint.anyOf.map((part) => Prisma.sql`p."name" ILIKE ${`%${part}%`}`), " OR ")})`);
      for (const part of constraint.noneOf) filters.push(Prisma.sql`p."name" NOT ILIKE ${`%${part}%`}`);
    }
    try {
      const rows = await db().$queryRaw<
        { id: string; text_score: number | null; vector_score: number | null }[]
      >(Prisma.sql`
        SELECT
          p."id" AS "id",
          ts_rank_cd(
            to_tsvector(
              'english',
              coalesce(p."name", '') || ' ' || coalesce(p."brand", '') || ' ' ||
              coalesce(p."description", '') || ' ' || array_to_string(p."tags", ' ') || ' ' ||
              coalesce(c."name", '')
            ),
            websearch_to_tsquery('english', ${queryText || input.query.trim() || "products"})
          ) AS "text_score",
          CASE WHEN e."embedding" IS NOT NULL
            THEN 1 - (e."embedding" <=> ${literal}::vector)
            ELSE 0
          END AS "vector_score"
        FROM "Product" p
        JOIN "Category" c ON c."id" = p."categoryId"
        LEFT JOIN "ProductEmbedding" e ON e."productId" = p."id" AND e."model" = ${model}
        WHERE ${Prisma.join(filters, " AND ")}
        ORDER BY (
          0.45 * LEAST(COALESCE(ts_rank_cd(
            to_tsvector(
              'english',
              coalesce(p."name", '') || ' ' || coalesce(p."brand", '') || ' ' ||
              coalesce(p."description", '') || ' ' || array_to_string(p."tags", ' ') || ' ' ||
              coalesce(c."name", '')
            ),
            websearch_to_tsquery('english', ${queryText || input.query.trim() || "products"})
          ), 0), 0) * 4.0
          + 0.55 * COALESCE(CASE WHEN e."embedding" IS NOT NULL THEN 1 - (e."embedding" <=> ${literal}::vector) ELSE 0 END, 0)
        ) DESC, p."rating" DESC, p."reviewCount" DESC, p."id" ASC
        LIMIT ${limit + offset}
      `);
      const maxText = Math.max(0.001, ...rows.map((row) => Number(row.text_score ?? 0)));
      const ranked = rows.map((row) => {
        const textScore = Math.min(1, Number(row.text_score ?? 0) / maxText);
        const vectorScore = Math.max(0, Number(row.vector_score ?? 0));
        return {
          id: row.id,
          textScore,
          vectorScore,
          score: 0.45 * textScore + 0.55 * vectorScore,
        };
      });
      ranked.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      return { rows: ranked.slice(offset, offset + limit), embeddingUsed: true };
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        "pgvector hybrid query failed; falling back to lexical ranking",
      );
    }
  }

  // Lexical fallback: fetch candidates scoped by hierarchy/filters and score in JS.
  const candidates = await db().product.findMany({
    where: buildWhere(input, intent),
    orderBy: [{ rating: "desc" }, { reviewCount: "desc" }, { id: "asc" }],
    take: 500,
    select: {
      id: true,
      name: true,
      brand: true,
      description: true,
      tags: true,
      specs: true,
      rating: true,
      reviewCount: true,
    },
  });
  let scored = candidates.map((product) => {
    const score = tokens.length > 0 ? lexicalScore(product, tokens, intent.wantsWarm) : 1;
    return { id: product.id, score, textScore: score, vectorScore: 0 };
  });
  if (tokens.length > 0) {
    const matching = scored.filter((row) => row.score > 0.05);
    // If strict token matching finds nothing, keep the hierarchy results rather
    // than returning an unhelpful empty list (semantic intent is still useful).
    if (matching.length > 0) scored = matching;
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return { rows: scored.slice(offset, offset + limit), embeddingUsed: false };
}

export async function hybridSearchProducts(input: HybridSearchInput): Promise<HybridSearchResult> {
  const started = performance.now();
  const intent = parseCatalogQuery(input.query);
  const limit = Math.max(1, Math.min(60, input.limit ?? 12));
  const offset = Math.max(0, input.offset ?? 0);
  const { rows, embeddingUsed } = await hybridRank({ ...input, limit, offset }, intent);
  const ids = rows.map((row) => row.id);
  const products = ids.length
    ? await db().product.findMany({ where: buildWhere(input, intent, ids), include: cardInclude })
    : [];
  const byId = new Map(products.map((product) => [product.id, product]));
  const hits: HybridHit[] = [];
  for (const row of rows) {
    const product = byId.get(row.id);
    if (!product) continue;
    const card = toProductCard(product);
    if (input.inStockOnly && !card.inStock) continue;
    hits.push({ product: card, score: row.score, textScore: row.textScore, vectorScore: row.vectorScore });
  }
  // Total is intentionally conservative: number of candidates considered is
  // expensive to compute under hybrid ranking, so use hits length when small.
  const total = hits.length < limit ? offset + hits.length : offset + limit + 1;
  return {
    hits,
    total,
    intent,
    embeddingUsed,
    backend: embeddingUsed ? "hybrid" : "lexical",
    tookMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

/** Ordered product ids for hybrid retrieval (used by catalog search service). */
export async function hybridRankedIds(input: HybridSearchInput): Promise<{
  ids: string[];
  embeddingUsed: boolean;
  intent: FashionQueryIntent;
}> {
  const intent = parseCatalogQuery(input.query);
  const { rows, embeddingUsed } = await hybridRank(input, intent);
  return { ids: rows.map((row) => row.id), embeddingUsed, intent };
}

export { parseCatalogQuery, parseFashionQuery, decimalToMinor };
