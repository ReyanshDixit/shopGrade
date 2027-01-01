import type { Metadata } from "next";
import Link from "next/link";
import { CheckoutView } from "@/components/store/checkout-view";
import { getSessionUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout",
  description: "Enter delivery details and choose an available payment method.",
};

export default async function CheckoutPage() {
  const user = await getSessionUser();
  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.04em] sm:text-4xl">
        Checkout
      </h1>
      {user ? (
        <p className="mt-2 text-sm text-muted">
          Signed in as <span className="font-semibold text-ink">{user.email}</span>. Delivery
          details below apply to this order.
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted">
          Checking out as a guest. Already have an account?{" "}
          <Link href="/login?next=%2Fcheckout" className="font-semibold text-moss hover:underline">
            Sign in
          </Link>{" "}
          for faster checkout and order tracking.
        </p>
      )}
      <div className="mt-6">
        <CheckoutView userEmail={user?.email ?? null} demoMode={getEnv().PAYMENTS_DEMO_MODE !== false} />
      </div>
    </div>
  );
}
