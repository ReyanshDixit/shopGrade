import type { Metadata } from "next";
import Link from "next/link";
import {
  FileText,
  PackageCheck,
  ScanSearch,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { AssistantChat } from "@/components/store/assistant-chat";
import { buttonStyles } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Shopping Assistant",
  description:
    "Ask ShopGrade's shopping assistant for products by size, budget and reviews, policy answers from our policy documents, and your own order status.",
  alternates: { canonical: "/assistant" },
  openGraph: {
    title: "Shopping Assistant · ShopGrade",
    description:
      "Natural-language product search, grounded policy answers and your own order status in one place.",
    url: "/assistant",
  },
};

const CAPABILITIES = [
  {
    icon: ScanSearch,
    title: "Live catalog search",
    body: "Sizes, budgets, brands, deals and ratings — read from the real catalog.",
  },
  {
    icon: FileText,
    title: "Policy answers",
    body: "Refunds, delivery, returns, payments and more, with links to the exact section.",
  },
  {
    icon: PackageCheck,
    title: "Your orders only",
    body: "Order status and history for the signed-in account, never anyone else's.",
  },
  {
    icon: ShieldCheck,
    title: "Grounded by default",
    body: "Works without an AI key, and never sends order history to an external AI provider.",
  },
];

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  const initialQuery = typeof rawQuery === "string" ? rawQuery.slice(0, 1000) : undefined;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-28 pt-8 sm:px-6 lg:px-8">
      <section className="grain overflow-hidden rounded-[28px] bg-forest px-6 py-10 text-cream sm:px-10 lg:px-12 lg:py-12">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-lime">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Shopping assistant
          </p>
          <h1 className="mt-4 font-display text-4xl font-extrabold leading-[1.05] tracking-[-0.045em] text-white sm:text-5xl">
            Ask in your own words.
            <br />
            Get answers from real data.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-cream/80">
            Looking for a T-shirt in size M under ₹8,000 with good reviews? Need the refund
            timeline or your latest order status? Ask here in English or Hinglish — product
            picks, policy citations and orders come straight from ShopGrade data.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/policies" className={buttonStyles({ variant: "accent" })}>
              Browse policies
            </Link>
            <Link
              href="/products"
              className="inline-flex h-11 items-center justify-center rounded-[28px] bg-white/10 px-6 text-sm font-semibold text-white transition-colors hover:bg-white/20"
            >
              Shop all products
            </Link>
          </div>
        </div>
        <div className="mt-8 grid gap-x-6 gap-y-4 border-t border-white/15 pt-6 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITIES.map((item) => (
            <div key={item.title} className="flex gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-lime">
                <item.icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-white">{item.title}</p>
                <p className="mt-0.5 text-xs leading-5 text-cream/70">{item.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="mt-6">
        <AssistantChat initialQuery={initialQuery} mode="page" />
      </div>

      <p className="mt-5 text-center text-xs leading-5 text-muted">
        Prefer reading the source? Every policy is on the{" "}
        <Link href="/policies" className="font-semibold text-moss underline-offset-2 hover:underline">
          policies page
        </Link>
        . For order-specific help by email, write to{" "}
        <a
          href="mailto:support@shopgrade.example"
          className="font-semibold text-moss underline-offset-2 hover:underline"
        >
          support@shopgrade.example
        </a>
        .
      </p>
    </div>
  );
}
