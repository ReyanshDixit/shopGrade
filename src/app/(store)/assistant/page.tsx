import type { Metadata } from "next";
import Link from "next/link";
import {
  PackageCheck,
  GraduationCap,
  ScanSearch,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { AssistantChat } from "@/components/store/assistant-chat";
import { buttonStyles } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Grade · ShopGrade Concierge",
  description:
    "Ask Grade, the ShopGrade Concierge, about 2,000 products across fashion, electronics, grocery, furniture, home, beauty and more, plus shipping estimates, demo orders and your own order status.",
  alternates: { canonical: "/assistant" },
  openGraph: {
    title: "Grade · ShopGrade Concierge",
    description:
      "Hybrid catalog search, deterministic shipping estimates, demo orders and real order status in one place.",
    url: "/assistant",
  },
};

const CAPABILITIES = [
  {
    icon: ScanSearch,
    title: "Hybrid catalog search",
    body: "Keyword + semantic search across 13 aisles and the full fashion tree. Try “headphones under ₹2,000” or “warm jacket for a 10-year-old boy”.",
  },
  {
    icon: Truck,
    title: "Shipping estimates",
    body: "Deterministic cost and ETA from the shipping rules table for any destination or pincode.",
  },
  {
    icon: PackageCheck,
    title: "Real demo orders",
    body: "Places a real order with status demo_placed and confirms shipping and ETA. No payment is taken.",
  },
  {
    icon: ShieldCheck,
    title: "Your orders only",
    body: "Order status and history come from your account, never anyone else's. Answers stay grounded.",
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
            <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
            Grade · ShopGrade Concierge
          </p>
          <h1 className="mt-4 font-display text-4xl font-extrabold leading-[1.05] tracking-[-0.045em] text-white sm:text-5xl">
            Meet Grade, your ShopGrade Concierge.
            <br />
            Catalog picks, delivery and demo orders.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-cream/80">
            Looking for headphones, a sofa, coffee, vitamins or a warm jacket for a
            10-year-old boy? Ask Grade in English or Hinglish. Grade searches the live
            2,000-product catalog, estimates shipping from real rules, places demo orders
            with status demo_placed and checks your own order status.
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
        Prefer reading the source? Grade&apos;s policy answers come from the{" "}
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
