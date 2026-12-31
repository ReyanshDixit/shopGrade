"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, FileText, Search } from "lucide-react";
import type { PolicySummary } from "@/lib/policies";

interface PolicyGroup {
  category: string;
  policies: PolicySummary[];
}

function formatUpdated(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function PolicyIndex({ groups }: { groups: PolicyGroup[] }) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (!normalized) return groups;
    return groups
      .map((group) => ({
        ...group,
        policies: group.policies.filter((policy) => {
          const haystack = [
            policy.title,
            policy.summary,
            policy.category,
            ...policy.aliases,
            ...policy.sections.map((section) => section.heading),
          ]
            .join(" ")
            .toLowerCase();
          return normalized.split(/\s+/).every((token) => haystack.includes(token));
        }),
      }))
      .filter((group) => group.policies.length > 0);
  }, [groups, normalized]);

  const total = filtered.reduce((sum, group) => sum + group.policies.length, 0);

  return (
    <div>
      <div className="relative mx-auto mt-8 max-w-2xl">
        <label htmlFor="policy-search" className="sr-only">
          Search policies and help articles
        </label>
        <Search
          className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          id="policy-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search refunds, shipping, UPI, warranty, account..."
          className="w-full rounded-[28px] bg-white py-4 pl-13 pr-5 text-sm text-ink shadow-[inset_0_0_0_1px_var(--color-line)] placeholder:text-muted/65 focus:outline-none focus:shadow-[inset_0_0_0_2px_var(--color-forest)]"
        />
      </div>
      <p className="mt-3 text-center text-xs font-medium text-muted" aria-live="polite">
        {normalized
          ? `${total} ${total === 1 ? "document" : "documents"} matching "${query.trim()}"`
          : "Search across every policy, FAQ and help article."}
      </p>

      {filtered.length === 0 ? (
        <div className="mx-auto mt-10 max-w-xl rounded-[28px] border border-[#e6e1d6] bg-white p-8 text-center">
          <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-cream text-moss">
            <FileText className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="mt-4 font-display text-xl font-bold tracking-[-0.03em]">
            No matching policy found
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Try a shorter phrase like &ldquo;refund&rdquo;, &ldquo;shipping&rdquo;, &ldquo;UPI&rdquo; or
            ask our shopping assistant.
          </p>
          <Link
            href={`/assistant?q=${encodeURIComponent(query.trim() || "What are your refund and shipping policies?")}`}
            className="mt-5 inline-flex h-11 items-center justify-center rounded-[28px] bg-forest px-6 text-sm font-semibold text-white transition-colors hover:bg-moss"
          >
            Ask the assistant
          </Link>
        </div>
      ) : (
        <div className="mt-12 space-y-12">
          {filtered.map((group) => (
            <section key={group.category} aria-labelledby={`category-${group.category.replace(/\s+/g, "-").toLowerCase()}`}>
              <div className="flex items-center gap-3">
                <h2
                  id={`category-${group.category.replace(/\s+/g, "-").toLowerCase()}`}
                  className="font-display text-2xl font-extrabold tracking-[-0.035em]"
                >
                  {group.category}
                </h2>
                <span className="rounded-full bg-cream px-3 py-1 text-xs font-bold text-moss">
                  {group.policies.length}
                </span>
              </div>
              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {group.policies.map((policy) => (
                  <Link
                    key={policy.slug}
                    href={`/policies/${policy.slug}`}
                    className="group flex flex-col rounded-[28px] border border-[#e6e1d6] bg-white p-6 transition-colors hover:border-moss/40 hover:bg-[#fcfbf7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-cream text-forest">
                        <FileText className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <ArrowUpRight
                        className="h-4 w-4 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-forest"
                        aria-hidden="true"
                      />
                    </div>
                    <h3 className="mt-5 font-display text-xl font-bold leading-snug tracking-[-0.03em] text-ink">
                      {policy.title}
                    </h3>
                    <p className="mt-2 line-clamp-3 text-sm leading-6 text-muted">{policy.summary}</p>
                    <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted/90">
                      <span>{policy.readingMinutes} min read</span>
                      <span aria-hidden="true">·</span>
                      <span>Updated {formatUpdated(policy.updatedAt)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
