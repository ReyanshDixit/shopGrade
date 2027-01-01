import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isMeiliConfigured, isOllamaConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";
import { metrics } from "@/lib/metrics";
import { cardInclude, toProductCard, type ProductCardDto } from "@/lib/services/product-service";
import {
  buildMeiliFilter,
  buildMeiliSort,
  escapeLikePattern,
  maxPageFor,
} from "@/lib/search/query";
import { getMeiliClient, productsIndexUid } from "@/lib/search/meili";
import {
  parseCatalogQuery,
  type FashionQueryIntent,
} from "@/lib/search/fashion-query";
import { explicitProductNameConstraint } from "@/lib/search/product-intent";
import { hybridRankedIds } from "@/lib/search/hybrid-search";
import type { ProductSearchInput } from "@/lib/validation/schemas";
import { cacheAside, searchCacheTtl } from "@/lib/cache";

export interface FacetValue {
  value: string;
  label: string;
  count: number;
}

export interface SearchFacets {
  categories: FacetValue[];
  brands: FacetValue[];
  tags: FacetValue[];
}

export interface SearchResult {
  products: ProductCardDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  facets: SearchFacets;
  backend: "meilisearch" | "postgres";
  tookMs: number;
}

function emptyFacets(): SearchFacets {
  return { categories: [], brands: [], tags: [] };
}

function emptyResult(
  input: ProductSearchInput,
  backend: "meilisearch" | "postgres",
  tookMs: number,
): SearchResult {
  return {
    products: [],
    total: 0,
    page: input.page,
    limit: input.limit,
    totalPages: 1,
    facets: emptyFacets(),
    backend,
    tookMs,
  };
}

function countToFacets(
  counts: Record<string, number> | undefined,
  labeler: (value: string) => string = (value) => value,
): FacetValue[] {
  if (!counts) return [];
  return Object.entries(counts)
    .map(([value, count]) => ({ value, label: labeler(value), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 30);
}

async function loadCategoryNamesBySlug(): Promise<Map<string, string>> {
  const categories = await db().category.findMany({
    select: { slug: true, name: true },
  });
  return new Map(categories.map((category) => [category.slug, category.name]));
}

/**
 * Expands a category slug to itself plus all descendants, so selecting "Men"
 * includes men-tops, men-bottoms and so on. Returns [] for an unknown slug.
 */
export async function resolveCategorySlugs(slug: string): Promise<string[]> {
  const categories = await db().category.findMany({
    select: { id: true, slug: true, parentId: true },
  });
  const bySlug = new Map(categories.map((category) => [category.slug, category]));
  const root = bySlug.get(slug);
  if (!root) return [];
  const childrenByParent = new Map<string, { id: string; slug: string }[]>();
  for (const category of categories) {
    if (!category.parentId) continue;
    const list = childrenByParent.get(category.parentId) ?? [];
    list.push({ id: category.id, slug: category.slug });
    childrenByParent.set(category.parentId, list);
  }
  const result = new Set<string>([root.slug]);
  const stack = [root.id];
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const child of childrenByParent.get(id) ?? []) {
      if (!result.has(child.slug)) {
        result.add(child.slug);
        stack.push(child.id);
      }
    }
  }
  return [...result];
}

/** Resolves the category slugs implied by explicit filters and query hierarchy. */
export async function resolveSearchCategorySlugs(
  input: ProductSearchInput,
  intent: FashionQueryIntent,
): Promise<string[] | null> {
  const explicit = input.category ? await resolveCategorySlugs(input.category) : null;
  const fromQuery = intent.categorySlugs.length > 0 ? intent.categorySlugs : null;
  if (explicit && fromQuery) {
    return explicit.filter((slug) => fromQuery.includes(slug));
  }
  return explicit ?? fromQuery;
}

async function searchMeili(
  input: ProductSearchInput,
  categorySlugs: string[] | null,
  intent: FashionQueryIntent,
): Promise<SearchResult> {
  const started = performance.now();
  const meili = getMeiliClient();
  if (!meili) throw new Error("Meilisearch is not configured");
  if (categorySlugs !== null && categorySlugs.length === 0) {
    return emptyResult(input, "meilisearch", 0);
  }
  const index = meili.index(productsIndexUid());
  const filters = buildMeiliFilter({ ...input, category: undefined });
  if (categorySlugs && categorySlugs.length > 0) {
    const escaped = categorySlugs.map((slug) => `categorySlug = ${JSON.stringify(slug)}`).join(" OR ");
    filters.push(categorySlugs.length === 1 ? escaped : `(${escaped})`);
  }
  const sort = buildMeiliSort(input.sort, Boolean(input.q));
  const query = intent.isScoped ? intent.searchText : input.q;

  const [response, categoryNames] = await Promise.all([
    index.search<{ id: string }>(query, {
      filter: filters.join(" AND "),
      facets: ["categorySlug", "brand", "tags"],
      sort,
      limit: input.limit,
      offset: (input.page - 1) * input.limit,
      attributesToRetrieve: ["id"],
    }),
    loadCategoryNamesBySlug(),
  ]);

  const ids = response.hits.map((hit) => hit.id);
  const products = ids.length
    ? await db().product.findMany({
        where: { id: { in: ids }, status: "ACTIVE" },
        include: cardInclude,
      })
    : [];
  const productMap = new Map(products.map((product) => [product.id, product]));
  const ordered = ids
    .map((id) => productMap.get(id))
    .filter((product): product is NonNullable<typeof product> => Boolean(product))
    .map(toProductCard);

  const total = response.estimatedTotalHits ?? ordered.length;
  const distribution = response.facetDistribution as Record<string, Record<string, number>> | undefined;
  const facets: SearchFacets = {
    categories: countToFacets(distribution?.categorySlug, (slug) => categoryNames.get(slug) ?? slug),
    brands: countToFacets(distribution?.brand),
    tags: countToFacets(distribution?.tags),
  };

  metrics.searchRequests.inc({ backend: "meilisearch" });
  return {
    products: ordered,
    total,
    page: input.page,
    limit: input.limit,
    totalPages: maxPageFor(total, input.limit),
    facets,
    backend: "meilisearch",
    tookMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function baseWhere(input: ProductSearchInput, categorySlugs: string[] | null): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = { status: "ACTIVE" };
  if (categorySlugs) where.category = { slug: { in: categorySlugs } };
  if (input.tag) where.tags = { has: input.tag };
  const constraint = explicitProductNameConstraint(input.q);
  if (constraint) {
    where.AND = [
      ...constraint.allOf.map((part) => ({ name: { contains: part, mode: "insensitive" as const } })),
      ...(constraint.anyOf.length ? [{ OR: constraint.anyOf.map((part) => ({ name: { contains: part, mode: "insensitive" as const } })) }] : []),
      ...constraint.noneOf.map((part) => ({ NOT: { name: { contains: part, mode: "insensitive" as const } } })),
    ];
  }
  if (input.minPrice !== undefined || input.maxPrice !== undefined) {
    where.basePrice = {
      ...(input.minPrice !== undefined ? { gte: input.minPrice } : {}),
      ...(input.maxPrice !== undefined ? { lte: input.maxPrice } : {}),
    };
  }
  return where;
}

async function fullTextMatchedIds(
  query: string,
  categorySlugs: string[] | null,
): Promise<string[]> {
  const term = query.trim();
  if (!term) return [];
  const like = `%${escapeLikePattern(term)}%`;
  const categoryFilter = categorySlugs
    ? Prisma.sql`AND p."categoryId" IN (SELECT "id" FROM "Category" WHERE "slug" IN (${Prisma.join(categorySlugs)}))`
    : Prisma.empty;
  const rows = await db().$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT p."id"
    FROM "Product" p
    WHERE p."status" = 'ACTIVE'
      ${categoryFilter}
      AND (
        to_tsvector(
          'english',
          coalesce(p."name", '') || ' ' || coalesce(p."brand", '') || ' ' || coalesce(p."description", '') || ' ' || array_to_string(p."tags", ' ')
        ) @@ websearch_to_tsquery('english', ${term})
        OR p."name" ILIKE ${like} ESCAPE '\\'
        OR p."brand" ILIKE ${like} ESCAPE '\\'
      )
    ORDER BY ts_rank(
      to_tsvector(
        'english',
        coalesce(p."name", '') || ' ' || coalesce(p."brand", '') || ' ' || coalesce(p."description", '') || ' ' || array_to_string(p."tags", ' ')
      ),
      websearch_to_tsquery('english', ${term})
    ) DESC, p."createdAt" DESC, p."id" ASC
    LIMIT 1000
  `);
  return rows.map((row) => row.id);
}

function orderByFor(sort: ProductSearchInput["sort"]): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case "price_asc":
      return [{ basePrice: "asc" }, { id: "asc" }];
    case "price_desc":
      return [{ basePrice: "desc" }, { id: "asc" }];
    case "rating":
      return [{ rating: "desc" }, { reviewCount: "desc" }, { id: "asc" }];
    case "newest":
    case "relevance":
    default:
      return [{ createdAt: "desc" }, { id: "asc" }];
  }
}

async function searchPostgres(
  input: ProductSearchInput,
  categorySlugs: string[] | null,
  intent: FashionQueryIntent,
): Promise<SearchResult> {
  const started = performance.now();
  if (categorySlugs !== null && categorySlugs.length === 0) {
    metrics.searchRequests.inc({ backend: "postgres" });
    return emptyResult(input, "postgres", 0);
  }
  const base = baseWhere(input, categorySlugs);
  let matchedIds: string[] | null = null;
  const trimmedQuery = input.q.trim();
  const hierarchyOnly = intent.isScoped && intent.searchText.length === 0;
  if (trimmedQuery && !hierarchyOnly) {
    // Hybrid BM25/full-text + pgvector ranking. Falls back to lexical matching
    // inside hybridRankedIds when Ollama embeddings are not available.
    try {
      const ranked = await hybridRankedIds({
        query: trimmedQuery,
        categorySlugs: categorySlugs ?? undefined,
        brand: input.brand,
        tag: input.tag,
        minPriceMinor: input.minPrice !== undefined ? Math.round(input.minPrice * 100) : undefined,
        maxPriceMinor: input.maxPrice !== undefined ? Math.round(input.maxPrice * 100) : undefined,
        limit: 60,
      });
      if (ranked.ids.length > 0) {
        matchedIds = ranked.ids;
      }
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        "hybrid search ranking failed; using PostgreSQL full-text fallback",
      );
    }
    if (!matchedIds) {
      matchedIds = await fullTextMatchedIds(intent.searchText || trimmedQuery, categorySlugs);
    }
    if (matchedIds.length === 0) {
      metrics.searchRequests.inc({ backend: "postgres" });
      return emptyResult(input, "postgres", Math.round((performance.now() - started) * 100) / 100);
    }
  }

  const facetWhere: Prisma.ProductWhereInput = {
    ...base,
    ...(matchedIds ? { id: { in: matchedIds } } : {}),
  };
  const listWhere: Prisma.ProductWhereInput = {
    ...facetWhere,
    ...(input.brand ? { brand: input.brand } : {}),
  };

  const offset = (input.page - 1) * input.limit;
  const preserveRelevance = Boolean(matchedIds && input.sort === "relevance");

  const [brandGroups, categoryGroups, tagRows, total, products] = await Promise.all([
    db().product.groupBy({
      by: ["brand"],
      where: facetWhere,
      _count: { _all: true },
      orderBy: { _count: { brand: "desc" } },
      take: 30,
    }),
    db().product.groupBy({
      by: ["categoryId"],
      where: facetWhere,
      _count: { _all: true },
      orderBy: { _count: { categoryId: "desc" } },
      take: 30,
    }),
    db().product.findMany({
      where: facetWhere,
      select: { tags: true },
      take: 2000,
    }),
    db().product.count({ where: listWhere }),
    preserveRelevance && matchedIds
      ? db().product.findMany({ where: listWhere, include: cardInclude, take: 1000 })
      : db().product.findMany({
          where: listWhere,
          orderBy: orderByFor(input.sort),
          skip: offset,
          take: input.limit,
          include: cardInclude,
        }),
  ]);

  const categoryIds = categoryGroups.map((group) => group.categoryId);
  const categories = categoryIds.length
    ? await db().category.findMany({
        where: { id: { in: categoryIds } },
        select: { id: true, name: true, slug: true },
      })
    : [];
  const categoryMap = new Map(categories.map((category) => [category.id, category]));

  let orderedProducts = products;
  let effectiveTotal = total;
  if (preserveRelevance && matchedIds) {
    const rank = new Map(matchedIds.map((id, index) => [id, index]));
    orderedProducts = [...products]
      .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9))
      .slice(offset, offset + input.limit);
    effectiveTotal = products.length;
  }

  const tagCounts = new Map<string, number>();
  for (const row of tagRows) {
    for (const tag of row.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }

  const facets: SearchFacets = {
    categories: categoryGroups
      .map((group) => {
        const category = categoryMap.get(group.categoryId);
        return {
          value: category?.slug ?? group.categoryId,
          label: category?.name ?? "Other",
          count: group._count._all,
        };
      })
      .filter((facet) => facet.label !== "Other")
      .slice(0, 20),
    brands: brandGroups.map((group) => ({
      value: group.brand,
      label: group.brand,
      count: group._count._all,
    })),
    tags: [...tagCounts.entries()]
      .map(([value, count]) => ({ value, label: value, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 20),
  };

  metrics.searchRequests.inc({ backend: "postgres" });
  return {
    products: orderedProducts.map(toProductCard),
    total: effectiveTotal,
    page: input.page,
    limit: input.limit,
    totalPages: maxPageFor(effectiveTotal, input.limit),
    facets,
    backend: "postgres",
    tookMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function searchCacheKey(input: ProductSearchInput): string {
  const normalized = {
    q: input.q.trim().toLowerCase().replace(/\s+/g, " "),
    category: input.category ?? null,
    brand: input.brand?.trim().toLowerCase() ?? null,
    tag: input.tag?.trim().toLowerCase() ?? null,
    minPrice: input.minPrice ?? null,
    maxPrice: input.maxPrice ?? null,
    sort: input.sort,
    page: input.page,
    limit: input.limit,
  };
  return `search:v1:${JSON.stringify(normalized)}`;
}

async function runSearch(input: ProductSearchInput): Promise<SearchResult> {
  const intent = parseCatalogQuery(input.q);
  const categorySlugs = await resolveSearchCategorySlugs(input, intent);
  if (!input.q.trim() || (intent.isScoped && !intent.searchText) || explicitProductNameConstraint(input.q)) {
    return searchPostgres(input, categorySlugs, intent);
  }

  // When Ollama embeddings are configured, PostgreSQL hybrid retrieval
  // (full-text BM25-style ranking + pgvector cosine similarity) is the primary
  // engine so semantic queries like "warm jacket for a 10-year-old boy" work.
  // Meilisearch remains the fast lexical path/fallback and is used for
  // typeahead when embeddings are not configured.
  if (isOllamaConfigured()) {
    try {
      const hybrid = await searchPostgres(input, categorySlugs, intent);
      if (hybrid.total > 0 || hybrid.products.length > 0 || (categorySlugs !== null && categorySlugs.length === 0)) {
        return hybrid;
      }
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        "PostgreSQL hybrid search failed, falling back to Meilisearch",
      );
    }
  }

  if (isMeiliConfigured()) {
    try {
      return await searchMeili(input, categorySlugs, intent);
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        "meilisearch query failed, falling back to PostgreSQL hybrid search",
      );
    }
  }
  return searchPostgres(input, categorySlugs, intent);
}

/**
 * Faceted catalog search with a short Redis cache-aside layer. Search results
 * are public and safe to cache; catalog/product writes purge the `search:`
 * prefix so shoppers never see stale prices or stock.
 */
export async function searchProducts(input: ProductSearchInput): Promise<SearchResult> {
  return cacheAside(searchCacheKey(input), searchCacheTtl(), () => runSearch(input));
}

export async function typeaheadProducts(
  query: string,
  limit = 5,
): Promise<{
  id: string;
  name: string;
  slug: string;
  brand: string;
  priceMinor: number;
  currency: string;
  catalogSource: ProductCardDto["catalogSource"];
  image: string | null;
}[]> {
  const term = query.trim();
  if (term.length < 2) return [];
  const result = await searchProducts({
    q: term,
    sort: "relevance",
    page: 1,
    limit: Math.min(limit, 10),
  });
  return result.products.slice(0, limit).map((product) => ({
    id: product.id,
    name: product.name,
    slug: product.slug,
    brand: product.brand,
    priceMinor: product.priceMinor,
    currency: product.currency,
    catalogSource: product.catalogSource,
    image: product.image,
  }));
}
