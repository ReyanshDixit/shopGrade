"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonStyles } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";
import type { CatalogSource } from "@prisma/client";

interface AdminProductRow {
  id: string;
  name: string;
  slug: string;
  brand: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  catalogSource: CatalogSource;
  categoryName: string;
  priceMinor: number;
  stock: number;
  reserved: number;
  sku: string;
  image: string | null;
  imageAlt: string;
  updatedAt: string;
}

interface ProductsResponse {
  products: AdminProductRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const STATUS_TONE: Record<string, "green" | "amber" | "neutral"> = {
  ACTIVE: "green",
  DRAFT: "amber",
  ARCHIVED: "neutral",
};

export function AdminProducts() {
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  const query = useQuery<ProductsResponse>({
    queryKey: ["admin", "products", q, status, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      return apiFetch<ProductsResponse>(`/api/admin/products?${params.toString()}`);
    },
  });

  const data = query.data;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Catalog</p>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-[-0.035em]">Products</h1>
          <p className="mt-1 text-sm text-muted">
            {data ? `${data.total.toLocaleString("en-IN")} products in scope` : "Loading catalog..."}
          </p>
        </div>
        <Link href="/admin/products/new" className={buttonStyles({})}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New product
        </Link>
      </div>

      <div className="rounded-[28px] bg-white p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <form
            className="relative flex-1"
            onSubmit={(event) => {
              event.preventDefault();
              setQ(searchInput.trim());
              setPage(1);
            }}
          >
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by name, brand, SKU or slug"
              aria-label="Search products"
              className="h-11 w-full rounded-[28px] bg-cream pl-11 pr-24 text-sm text-ink placeholder:text-muted/70 focus:outline-none focus:shadow-[inset_0_0_0_2px_var(--color-forest)]"
            />
            <Button type="submit" size="sm" className="absolute right-1.5 top-1/2 -translate-y-1/2">
              Search
            </Button>
          </form>
          <select
            value={status}
            aria-label="Filter by status"
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="h-11 rounded-[28px] bg-cream px-4 text-sm font-semibold text-ink focus:outline-none focus:shadow-[inset_0_0_0_2px_var(--color-forest)]"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="DRAFT">Draft</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Refresh products"
            onClick={() => void query.refetch()}
          >
            <RefreshCw className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
          </Button>
        </div>

        <div className="mt-5">
          {query.isLoading ? (
            <div className="flex flex-col gap-3">
              {[0, 1, 2, 3, 4].map((index) => (
                <div key={index} className="h-16 animate-pulse rounded-2xl bg-cream" />
              ))}
            </div>
          ) : query.isError ? (
            <div className="py-10 text-center">
              <p className="font-display text-lg font-bold">Could not load products</p>
              <p className="mt-1 text-sm text-muted">{(query.error as Error).message}</p>
            </div>
          ) : !data || data.products.length === 0 ? (
            <div className="py-10 text-center">
              <p className="font-display text-lg font-bold">No products found</p>
              <p className="mt-1 text-sm text-muted">
                Adjust the filters or create your first product.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.08em] text-muted">
                    <th className="pb-3 font-semibold">Product</th>
                    <th className="pb-3 font-semibold">Status</th>
                    <th className="pb-3 font-semibold">SKU</th>
                    <th className="pb-3 text-right font-semibold">Price</th>
                    <th className="pb-3 text-right font-semibold">Available</th>
                    <th className="pb-3 text-right font-semibold">Updated</th>
                    <th className="pb-3 text-right font-semibold">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.products.map((product) => {
                    const available = Math.max(0, product.stock - product.reserved);
                    return (
                      <tr key={product.id}>
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-3">
                            <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-sand">
                              {product.image ? (
                                // eslint-disable-next-line @next/next/no-img-element -- admin thumbnails can come from arbitrary remote catalog or S3 hosts
                                <img
                                  src={product.image}
                                  alt=""
                                  loading="lazy"
                                  className="h-full w-full object-cover"
                                />
                              ) : null}
                            </span>
                            <div className="min-w-0">
                              <p className="max-w-[280px] truncate font-semibold">{product.name}</p>
                              <p className="text-xs text-muted">
                                {product.brand} · {product.categoryName}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <Badge tone={STATUS_TONE[product.status] ?? "neutral"}>
                            {product.status}
                          </Badge>
                          <span className="mt-1 block">
                            <Badge tone={product.catalogSource === "SUPPLIER" ? "green" : "amber"}>
                              {product.catalogSource === "DEMO"
                                ? "Simulation"
                                : product.catalogSource === "SUPPLIER"
                                  ? "Supplier"
                                  : "Unverified"}
                            </Badge>
                          </span>
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs text-muted">{product.sku}</td>
                        <td className="py-3 pr-4 text-right font-semibold">
                          {formatMinor(product.priceMinor)}
                        </td>
                        <td className="py-3 pr-4 text-right">
                          <span className={available <= 5 ? "font-bold text-clay" : "font-semibold"}>
                            {available.toLocaleString("en-IN")}
                          </span>
                          {product.reserved > 0 ? (
                            <span className="block text-xs text-muted">
                              {product.reserved} reserved
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4 text-right text-xs text-muted">
                          {new Date(product.updatedAt).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </td>
                        <td className="py-3 text-right">
                          <Link
                            href={`/admin/products/${product.id}`}
                            className="inline-flex h-9 items-center rounded-full bg-cream px-4 text-xs font-semibold text-ink transition-colors hover:bg-sand"
                          >
                            Edit
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {data && data.totalPages > 1 ? (
          <div className="mt-5 flex items-center justify-between border-t border-line pt-4 text-sm">
            <p className="text-muted">
              Page {data.page} of {data.totalPages}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Prev
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= data.totalPages}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
