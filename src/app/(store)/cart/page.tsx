import type { Metadata } from "next";
import { CartView } from "@/components/store/cart-view";

export const metadata: Metadata = {
  title: "Your cart",
  description: "Review the items in your shopGrade cart before checkout.",
};

export default async function CartPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const params = await searchParams;
  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
      <h1 className="font-display text-4xl font-extrabold tracking-[-0.04em] sm:text-5xl">
        Your cart
      </h1>
      <p className="mt-2 text-sm text-muted">
        Stock is re-verified when you start checkout, so nothing sells out under you.
      </p>
      <div className="mt-8">
        <CartView cancelled={params.checkout === "cancelled"} />
      </div>
    </div>
  );
}
