import type { Metadata } from "next";
import Link from "next/link";
import { AssistantChat } from "@/components/store/assistant-chat";

export const metadata: Metadata = {
  title: "Grade · ShopGrade",
  description: "Find products, get delivery estimates, explore policies and check your own orders with Grade.",
  alternates: { canonical: "/assistant" },
  openGraph: {
    title: "Grade · ShopGrade",
    description: "Your shopping assistant.",
    url: "/assistant",
  },
};

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  const initialQuery = typeof rawQuery === "string" ? rawQuery.slice(0, 1000) : undefined;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6 lg:px-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold tracking-[-0.035em] text-ink">Grade</h1>
        <nav aria-label="Shopping help" className="flex flex-wrap items-center gap-4 text-sm text-moss">
          <Link href="/products" className="font-medium underline-offset-4 hover:underline">Shop products</Link>
          <Link href="/policies" className="font-medium underline-offset-4 hover:underline">Policies</Link>
        </nav>
      </div>
      <AssistantChat initialQuery={initialQuery} mode="page" />
    </div>
  );
}
