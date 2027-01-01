import type { Metadata } from "next";
import { CartView } from "@/components/store/cart-view";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your bag",
  description: "Review the items in your ShopGrade bag before checkout.",
};

export default async function CartPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const params = await searchParams;
  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.04em] sm:text-4xl">
        Your bag
      </h1>
      <p className="mt-1.5 text-sm text-muted">
        Update quantities, remove items, and review your order summary before checkout.
      </p>
      <div className="mt-6">
        <CartView cancelled={params.checkout === "cancelled"} demoMode={getEnv().PAYMENTS_DEMO_MODE !== false} />
      </div>
    </div>
  );
}
