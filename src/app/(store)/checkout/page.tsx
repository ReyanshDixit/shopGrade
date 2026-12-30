import type { Metadata } from "next";
import { CheckoutView } from "@/components/store/checkout-view";
import { requirePageUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout",
  description: "Enter delivery details and continue to secure payment.",
};

export default async function CheckoutPage() {
  const user = await requirePageUser("/checkout");
  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.04em] sm:text-4xl">
        Checkout
      </h1>
      <p className="mt-2 text-sm text-muted">
        Signed in as <span className="font-semibold text-ink">{user.email}</span>. Delivery details
        below apply to this order.
      </p>
      <div className="mt-6">
        <CheckoutView />
      </div>
    </div>
  );
}
