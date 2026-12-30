"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search, X } from "lucide-react";
import { formatMinor } from "@/lib/money";
import { apiFetch } from "@/lib/api-client";
import { catalogSourceShortLabel } from "@/lib/catalog/source";

interface Suggestion {
  id: string;
  name: string;
  slug: string;
  brand: string;
  priceMinor: number;
  currency: string;
  catalogSource: "DEMO" | "UNVERIFIED" | "SUPPLIER";
  image: string | null;
}

export function SearchBar({ className = "" }: { className?: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const data = await apiFetch<{ results: Suggestion[] }>(
          `/api/search/products?q=${encodeURIComponent(term)}`,
          { signal: controller.signal },
        );
        setResults(data.results);
      } catch {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  function goToProduct(slug: string) {
    setOpen(false);
    setQuery("");
    router.push(`/products/${slug}`);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const term = query.trim();
    setOpen(false);
    router.push(term ? `/products?q=${encodeURIComponent(term)}` : "/products");
  }

  const showDropdown = open && query.trim().length >= 2;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <form onSubmit={submit} role="search" className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="Search products, brands and more"
          aria-label="Search products"
          className="h-10 w-full rounded-xl border border-[#e6e1d6] bg-cream/60 pl-10 pr-10 text-sm text-ink placeholder:text-muted/70 focus:border-forest focus:bg-white focus:outline-none"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              setResults([]);
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-muted transition-colors hover:bg-sand hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </form>

      {showDropdown ? (
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-2xl border border-[#e6e1d6] bg-white p-2 shadow-soft">
          {loading ? (
            <div className="flex items-center gap-2 px-4 py-3 text-sm text-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Searching...
            </div>
          ) : results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted">
              No matches for &ldquo;{query.trim()}&rdquo;. Try a different keyword.
            </p>
          ) : (
            <ul className="flex flex-col">
              {results.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => goToProduct(item.slug)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#efeae0] bg-white p-1 text-xs font-semibold text-muted">
                      {item.image ? (
                        // eslint-disable-next-line @next/next/no-img-element -- thumbnails come from remote dataset/CDN or presigned S3 hosts not known at build time
                        <img
                          src={item.image}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        item.brand.slice(0, 2).toUpperCase()
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink">
                        {item.name}
                      </span>
                      <span className="block text-xs text-muted">
                        {item.brand} · {catalogSourceShortLabel(item.catalogSource)}
                      </span>
                    </span>
                    <span className="text-sm font-semibold text-ink">
                      {formatMinor(item.priceMinor, item.currency)}
                    </span>
                  </button>
                </li>
              ))}
              <li className="mt-1 border-t border-line px-3 pb-1 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    router.push(`/products?q=${encodeURIComponent(query.trim())}`);
                  }}
                  className="w-full rounded-lg py-2 text-center text-sm font-semibold text-moss transition-colors hover:bg-cream"
                >
                  View all results
                </button>
              </li>
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
