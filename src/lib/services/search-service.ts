import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isMeiliConfigured } from "@/lib/env";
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
import type { ProductSearchInput } from "@/lib/validation/schemas";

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

async function searchMeili(input: ProductSearchInput): Promise<SearchResult> {
  const started = performance.now();
  const meili = getMeiliClient();
  if (!meili) throw new Error("Meilisearch is not configured");
  const index = meili.index(productsIndexUid());
  const filters = buildMeiliFilter(input);
  const sort = buildMeiliSort(input.sort, Boolean(input.q));

  const [response, categoryNames] = await Promise.all([
    index.search<{ id: string }>(input.q, {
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

function baseWhere(input: ProductSearchInput): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = { status: "ACTIVE" };
  if (input.category) where.category = { slug: input.category };
  if (input.tag) where.tags = { has: input.tag };
  if (input.minPrice !== undefined || input.maxPrice !== undefined) {
    where.basePrice = {
      ...(input.minPrice !== undefined ? { gte: input.minPrice } : {}),
      ...(input.maxPrice !== undefined ? { lte: input.maxPrice } : {}),
    };
  }
  return where;
}

async function fullTextMatchedIds(query: string): Promise<string[]> {
  const term = query.trim();
  if (!term) return [];
  const like = `%${escapeLikePattern(term)}%`;
  const rows = await db().$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT p."id"
    FROM "Product" p
    WHERE p."status" = 'ACTIVE'
      AND (
        to_tsvector(
          'english',
          coalesce(p."name", '') || ' ' || coalesce(p."brand", '') || ' ' || coalesce(p."description", '')
        ) @@ websearch_to_tsquery('english', ${term})
        OR p."name" ILIKE ${like} ESCAPE '\\'
        OR p."brand" ILIKE ${like} ESCAPE '\\'
      )
    ORDER BY ts_rank(
      to_tsvector(
        'english',
        coalesce(p."name", '') || ' ' || coalesce(p."brand", '') || ' ' || coalesce(p."description", '')
      ),
      websearch_to_tsquery('english', ${term})
    ) DESC, p."createdAt" DESC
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

async function searchPostgres(input: ProductSearchInput): Promise<SearchResult> {
  const started = performance.now();
  const base = baseWhere(input);
  let matchedIds: string[] | null = null;
  if (input.q.trim()) {
    matchedIds = await fullTextMatchedIds(input.q);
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

export async function searchProducts(input: ProductSearchInput): Promise<SearchResult> {
  if (isMeiliConfigured()) {
    try {
      return await searchMeili(input);
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        "meilisearch query failed, falling back to PostgreSQL full-text search",
      );
    }
  }
  return searchPostgres(input);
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
