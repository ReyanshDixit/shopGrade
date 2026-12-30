"use client";

import { useRouter } from "next/navigation";
import type { ProductSort } from "@/lib/validation/schemas";

const OPTIONS: { value: ProductSort; label: string }[] = [
  { value: "relevance", label: "Most relevant" },
  { value: "newest", label: "Newest first" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "rating", label: "Top rated" },
];

export function SortSelect({
  value,
  baseParams,
}: {
  value: ProductSort;
  baseParams: Record<string, string>;
}) {
  const router = useRouter();

  return (
    <label className="inline-flex items-center gap-2 text-sm text-muted">
      <span className="hidden sm:inline">Sort by</span>
      <select
        aria-label="Sort products"
        value={value}
        onChange={(event) => {
          const params = new URLSearchParams(baseParams);
          if (event.target.value === "relevance") params.delete("sort");
          else params.set("sort", event.target.value);
          params.delete("page");
          const query = params.toString();
          router.push(query ? `/products?${query}` : "/products");
        }}
        className="h-10 rounded-xl border border-[#e6e1d6] bg-white px-3 pr-8 text-sm font-semibold text-ink shadow-[inset_0_0_0_1px_var(--color-line)] focus:outline-none focus:shadow-[inset_0_0_0_2px_var(--color-forest)]"
      >
        {OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
