import Link from "next/link";
import type { Metadata } from "next";
import { ChevronLeft, ChevronRight, SlidersHorizontal, X } from "lucide-react";
import { ProductCard } from "@/components/store/product-card";
import { SortSelect } from "@/components/store/sort-select";
import { PriceFilter } from "@/components/store/price-filter";
import { buttonStyles } from "@/components/ui/button";
import { parseProductSearchParams, type RawSearchParams } from "@/lib/search/query";
import { searchProducts, type SearchResult } from "@/lib/services/search-service";
import { hasActiveFilters } from "@/lib/search/query";
import { logger } from "@/lib/logger";
import type { ProductSearchInput } from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Shop all products",
  description:
    "Browse 2,000 products across fashion, electronics, grocery, furniture, home decor, beauty, health, sports, pet supplies, books, automotive and tools.",
};

const TAG_LABELS: Record<string, string> = {
  deal: "Deals",
  bestseller: "Bestsellers",
  new: "New arrivals",
  featured: "Featured",
};

function tagLabel(tag: string): string {
  return TAG_LABELS[tag] ?? tag.replace(/-/g, " ");
}

function toBaseParams(input: ProductSearchInput): Record<string, string> {
  const params: Record<string, string> = {};
  if (input.q) params.q = input.q;
  if (input.category) params.category = input.category;
  if (input.brand) params.brand = input.brand;
  if (input.tag) params.tag = input.tag;
  if (input.minPrice !== undefined) params.minPrice = String(input.minPrice);
  if (input.maxPrice !== undefined) params.maxPrice = String(input.maxPrice);
  if (input.sort !== "relevance") params.sort = input.sort;
  return params;
}

function hrefWith(
  base: Record<string, string>,
  overrides: Record<string, string | undefined>,
): string {
  const params = new URLSearchParams(base);
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) params.delete(key);
    else params.set(key, value);
  }
  params.delete("page");
  const query = params.toString();
  return query ? `/products?${query}` : "/products";
}

function emptyResult(input: ProductSearchInput): SearchResult {
  return {
    products: [],
    total: 0,
    page: input.page,
    limit: input.limit,
    totalPages: 1,
    facets: { categories: [], brands: [], tags: [] },
    backend: "postgres",
    tookMs: 0,
  };
}

async function loadResults(input: ProductSearchInput): Promise<SearchResult> {
  try {
    return await searchProducts(input);
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "product listing query failed",
    );
    return emptyResult(input);
  }
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const raw = await searchParams;
  const input = parseProductSearchParams(raw);
  const result = await loadResults(input);
  const base = toBaseParams(input);
  const filtersActive = hasActiveFilters(input);
  const start = result.total === 0 ? 0 : (result.page - 1) * result.limit + 1;
  const end = Math.min(result.total, result.page * result.limit);

  const pageNumbers: number[] = [];
  const firstPage = Math.max(1, Math.min(result.page - 2, result.totalPages - 4));
  for (let page = firstPage; page <= Math.min(result.totalPages, firstPage + 4); page += 1) {
    pageNumbers.push(page);
  }

  const chipLabel = input.q
    ? `“${input.q}”`
    : input.category
      ? result.facets.categories.find((facet) => facet.value === input.category)?.label ??
        input.category
      : input.tag
        ? tagLabel(input.tag)
        : null;

  const clearHref = input.q ? `/products?q=${encodeURIComponent(input.q)}` : "/products";

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-1.5">
        <nav aria-label="Breadcrumb" className="text-xs font-medium text-muted">
          <Link href="/" className="hover:text-ink">
            Home
          </Link>
          <span className="mx-2">/</span>
          <span className="text-ink">Shop</span>
        </nav>
        <h1 className="font-display text-3xl font-extrabold tracking-[-0.04em] sm:text-4xl">
          {chipLabel ?? "All products"}
        </h1>
        <p className="max-w-2xl text-sm text-muted">
          {filtersActive
            ? `${result.total.toLocaleString("en-IN")} matching product${result.total === 1 ? "" : "s"} found.`
            : "Fashion for Men, Women, Boys and Girls across tops, bottoms, dresses, outerwear, footwear and accessories."}
        </p>
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[250px_1fr]">
        <aside className="flex flex-col gap-4 lg:sticky lg:top-24">
          <div className="rounded-2xl border border-[#e6e1d6] bg-white p-4">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-moss" aria-hidden="true" />
              <h2 className="text-sm font-bold tracking-[-0.01em]">Filters</h2>
              {filtersActive ? (
                <Link
                  href={clearHref}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-berry transition-colors hover:bg-[#fbecef]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  Clear all
                </Link>
              ) : null}
            </div>

            {result.facets.categories.length > 0 ? (
              <div className="mt-4">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                  Category
                </h3>
                <ul className="mt-2 flex max-h-72 flex-col gap-0.5 overflow-auto pr-1">
                  {result.facets.categories.slice(0, 16).map((facet) => {
                    const selected = input.category === facet.value;
                    return (
                      <li key={facet.value}>
                        <Link
                          href={hrefWith(base, {
                            category: selected ? undefined : facet.value,
                          })}
                          aria-current={selected ? "true" : undefined}
                          className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
                            selected
                              ? "bg-forest font-semibold text-white"
                              : "text-ink hover:bg-cream"
                          }`}
                        >
                          <span className="truncate">{facet.label}</span>
                          <span className={`ml-2 text-xs ${selected ? "text-lime" : "text-muted"}`}>
                            {facet.count}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {result.facets.brands.length > 0 ? (
              <div className="mt-4 border-t border-[#efeae0] pt-4">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                  Brand
                </h3>
                <ul className="mt-2 flex max-h-64 flex-col gap-0.5 overflow-auto pr-1">
                  {result.facets.brands.slice(0, 24).map((facet) => {
                    const selected = input.brand === facet.value;
                    return (
                      <li key={facet.value}>
                        <Link
                          href={hrefWith(base, {
                            brand: selected ? undefined : facet.value,
                          })}
                          aria-current={selected ? "true" : undefined}
                          className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
                            selected
                              ? "bg-forest font-semibold text-white"
                              : "text-ink hover:bg-cream"
                          }`}
                        >
                          <span className="truncate">{facet.label}</span>
                          <span className={`ml-2 text-xs ${selected ? "text-lime" : "text-muted"}`}>
                            {facet.count}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {result.facets.tags.length > 0 ? (
              <div className="mt-4 border-t border-[#efeae0] pt-4">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                  Collections
                </h3>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {result.facets.tags.slice(0, 12).map((facet) => {
                    const selected = input.tag === facet.value;
                    return (
                      <Link
                        key={facet.value}
                        href={hrefWith(base, {
                          tag: selected ? undefined : facet.value,
                        })}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                          selected
                            ? "bg-forest text-white"
                            : "bg-cream text-ink hover:bg-sand"
                        }`}
                      >
                        {tagLabel(facet.value)}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="mt-4 border-t border-[#efeae0] pt-4">
              <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                Price (₹)
              </h3>
              <PriceFilter
                baseParams={base}
                minPrice={input.minPrice}
                maxPrice={input.maxPrice}
              />
            </div>
          </div>
        </aside>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e6e1d6] bg-white px-4 py-2.5">
            <p className="text-sm text-muted" aria-live="polite">
              {result.total > 0 ? (
                <>
                  Showing <strong className="text-ink">{start.toLocaleString("en-IN")}</strong>–
                  <strong className="text-ink">{end.toLocaleString("en-IN")}</strong> of{" "}
                  <strong className="text-ink">{result.total.toLocaleString("en-IN")}</strong>
                </>
              ) : (
                "No products found"
              )}
            </p>
            <SortSelect value={input.sort} baseParams={base} />
          </div>

          {result.products.length > 0 ? (
            <div className="mt-5 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
              {result.products.map((product, index) => (
                <ProductCard key={product.id} product={product} priority={index < 4} />
              ))}
            </div>
          ) : (
            <div className="mt-5 flex flex-col items-center rounded-2xl border border-[#e6e1d6] bg-white px-6 py-16 text-center">
              <h2 className="font-display text-2xl font-bold tracking-[-0.03em]">
                Nothing matched that search
              </h2>
              <p className="mt-2 max-w-md text-sm text-muted">
                Try a broader keyword, remove a filter, or browse the full catalog.
              </p>
              <Link href="/products" className={buttonStyles({ className: "mt-6 rounded-xl" })}>
                Browse all products
              </Link>
            </div>
          )}

          {result.totalPages > 1 ? (
            <nav aria-label="Pagination" className="mt-10 flex flex-wrap items-center justify-center gap-2">
              {result.page > 1 ? (
                <Link
                  href={hrefWith(base, { page: String(result.page - 1) })}
                  rel="prev"
                  className="inline-flex h-10 items-center gap-1 rounded-xl border border-[#e6e1d6] bg-white px-4 text-sm font-semibold text-ink transition-colors hover:bg-cream"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Prev
                </Link>
              ) : null}
              {pageNumbers.map((page) => (
                <Link
                  key={page}
                  href={hrefWith(base, { page: String(page) })}
                  aria-current={page === result.page ? "page" : undefined}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl text-sm font-semibold transition-colors ${
                    page === result.page
                      ? "bg-forest text-white"
                      : "border border-[#e6e1d6] bg-white text-ink hover:bg-cream"
                  }`}
                >
                  {page}
                </Link>
              ))}
              {result.page < result.totalPages ? (
                <Link
                  href={hrefWith(base, { page: String(result.page + 1) })}
                  rel="next"
                  className="inline-flex h-10 items-center gap-1 rounded-xl border border-[#e6e1d6] bg-white px-4 text-sm font-semibold text-ink transition-colors hover:bg-cream"
                >
                  Next
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              ) : null}
            </nav>
          ) : null}
        </div>
      </div>
    </div>
  );
}
