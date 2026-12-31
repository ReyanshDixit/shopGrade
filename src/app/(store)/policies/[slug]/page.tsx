import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Clock3, MessageCircleQuestion, ShieldCheck } from "lucide-react";
import { PolicyMarkdown } from "@/components/store/policy-markdown";
import { buttonStyles } from "@/components/ui/button";
import {
  getPolicyBySlug,
  getRelatedPolicies,
  listPolicyDocs,
} from "@/lib/policies";

export function generateStaticParams() {
  return listPolicyDocs().map((doc) => ({ slug: doc.slug }));
}

function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const doc = getPolicyBySlug(slug);
  if (!doc) return { title: "Policy not found" };
  return {
    title: doc.title,
    description: doc.summary,
    alternates: { canonical: `/policies/${doc.slug}` },
    openGraph: {
      title: `${doc.title} · ShopGrade`,
      description: doc.summary,
      type: "article",
      url: `/policies/${doc.slug}`,
    },
  };
}

export default async function PolicyDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const doc = getPolicyBySlug(slug);
  if (!doc) notFound();
  if (doc.slug !== slug.toLowerCase()) permanentRedirect(`/policies/${doc.slug}`);
  const related = getRelatedPolicies(doc.slug, 4);
  const toc = doc.sections.filter((section) => section.level === 2);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted">
        <Link href="/policies" className="inline-flex items-center gap-1.5 hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          All policies
        </Link>
        <span aria-hidden="true">/</span>
        <span>{doc.category}</span>
        <span aria-hidden="true">/</span>
        <span className="text-ink">{doc.title}</span>
      </nav>

      <div className="mt-5 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <article className="min-w-0 rounded-[28px] border border-[#e6e1d6] bg-white px-5 py-8 sm:px-10 sm:py-10">
          <header className="border-b border-[#eee9de] pb-7">
            <p className="inline-flex items-center gap-2 rounded-full bg-cream px-3 py-1.5 text-xs font-bold uppercase tracking-[0.12em] text-moss">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {doc.category}
            </p>
            <h1 className="mt-4 font-display text-3xl font-extrabold leading-[1.08] tracking-[-0.045em] text-ink sm:text-[2.6rem]">
              {doc.title}
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-7 text-muted">{doc.summary}</p>
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-muted">
              <span>Effective {formatDate(doc.updatedAt)}</span>
              <span className="inline-flex items-center gap-1.5">
                <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                {doc.readingMinutes} min read
              </span>
            </div>
          </header>

          <div className="pt-7">
            <PolicyMarkdown markdown={doc.body} />
          </div>

          <footer className="mt-10 rounded-2xl bg-cream p-5 text-sm leading-6 text-muted">
            <p className="font-semibold text-ink">Questions about this policy?</p>
            <p className="mt-1">
              Email{" "}
              <a
                href="mailto:support@shopgrade.example"
                className="font-semibold text-moss underline decoration-moss/40 underline-offset-2 hover:text-forest"
              >
                support@shopgrade.example
              </a>{" "}
              or ask the shopping assistant for a quick summary with links back to this page.
            </p>
          </footer>
        </article>

        <aside className="space-y-5 lg:sticky lg:top-24">
          <div className="rounded-[28px] border border-[#e6e1d6] bg-white p-5">
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-moss">
              On this page
            </h2>
            <nav aria-label="Table of contents" className="mt-4">
              <ol className="space-y-2.5 text-sm">
                {toc.map((section) => (
                  <li key={section.slug}>
                    <a
                      href={`#${section.slug}`}
                      className="block rounded-lg px-2 py-1 text-ink/75 transition-colors hover:bg-cream hover:text-ink"
                    >
                      {section.heading}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          </div>

          <div className="rounded-[28px] bg-forest p-5 text-cream">
            <MessageCircleQuestion className="h-6 w-6 text-lime" aria-hidden="true" />
            <h2 className="mt-3 font-display text-xl font-bold tracking-[-0.03em] text-white">
              Ask about {doc.title.toLowerCase()}
            </h2>
            <p className="mt-2 text-sm leading-6 text-cream/75">
              Get an instant answer grounded in this policy, with a citation to the relevant section.
            </p>
            <Link
              href={`/assistant?q=${encodeURIComponent(`Can you explain your ${doc.title.toLowerCase()}?`)}`}
              className={buttonStyles({ variant: "accent", size: "sm", className: "mt-4 w-full" })}
            >
              Ask the assistant
            </Link>
          </div>

          <div className="rounded-[28px] border border-[#e6e1d6] bg-white p-5">
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-moss">
              Related policies
            </h2>
            <ul className="mt-4 space-y-1">
              {related.map((item) => (
                <li key={item.slug}>
                  <Link
                    href={`/policies/${item.slug}`}
                    className="group flex items-center justify-between gap-3 rounded-xl px-2 py-2 text-sm font-medium text-ink/80 transition-colors hover:bg-cream hover:text-ink"
                  >
                    {item.title}
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted group-hover:text-forest" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
