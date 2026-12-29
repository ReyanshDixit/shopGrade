import {
  productSearchSchema,
  type ProductSearchInput,
  type ProductSort,
} from "@/lib/validation/schemas";

export type RawSearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

const SEARCH_DEFAULTS: ProductSearchInput = productSearchSchema.parse({});

export function parseProductSearchParams(
  raw: RawSearchParams,
  overrides?: Partial<ProductSearchInput>,
): ProductSearchInput {
  const flat: Record<string, string | undefined> = {};
  for (const key of [
    "q",
    "category",
    "brand",
    "tag",
    "minPrice",
    "maxPrice",
    "sort",
    "page",
    "limit",
  ]) {
    flat[key] = first(raw[key]);
  }
  const merged: Record<string, unknown> = { ...flat, ...overrides };
  const shape = productSearchSchema.shape;

  const pick = <K extends keyof ProductSearchInput>(
    key: K,
  ): ProductSearchInput[K] => {
    const parsed = shape[key].safeParse(merged[key]);
    return parsed.success ? (parsed.data as ProductSearchInput[K]) : SEARCH_DEFAULTS[key];
  };

  return {
    q: pick("q"),
    category: pick("category"),
    brand: pick("brand"),
    tag: pick("tag"),
    minPrice: pick("minPrice"),
    maxPrice: pick("maxPrice"),
    sort: pick("sort"),
    page: pick("page"),
    limit: pick("limit"),
  };
}

export function buildMeiliFilter(input: ProductSearchInput): string[] {
  const filters = ['status = "ACTIVE"'];
  if (input.category) filters.push(`categorySlug = ${JSON.stringify(input.category)}`);
  if (input.brand) filters.push(`brand = ${JSON.stringify(input.brand)}`);
  if (input.tag) filters.push(`tags = ${JSON.stringify(input.tag)}`);
  if (input.minPrice !== undefined) filters.push(`basePrice >= ${input.minPrice}`);
  if (input.maxPrice !== undefined) filters.push(`basePrice <= ${input.maxPrice}`);
  return filters;
}

export function buildMeiliSort(
  sort: ProductSort,
  hasQuery: boolean,
): string[] | undefined {
  switch (sort) {
    case "price_asc":
      return ["basePrice:asc"];
    case "price_desc":
      return ["basePrice:desc"];
    case "rating":
      return ["rating:desc", "reviewCount:desc"];
    case "newest":
      return ["createdAt:desc"];
    case "relevance":
    default:
      return hasQuery ? undefined : ["createdAt:desc"];
  }
}

export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export function hasActiveFilters(input: ProductSearchInput): boolean {
  return Boolean(
    input.q ||
      input.category ||
      input.brand ||
      input.tag ||
      input.minPrice !== undefined ||
      input.maxPrice !== undefined,
  );
}

export function maxPageFor(total: number, limit: number): number {
  return Math.max(1, Math.ceil(total / limit));
}
