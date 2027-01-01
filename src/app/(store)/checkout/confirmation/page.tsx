import type { Metadata } from "next";
import { CheckoutConfirmation } from "@/components/store/checkout-confirmation";
import { getSessionUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Order confirmation",
  description: "Review your ShopGrade order status, items and totals.",
};

export default async function CheckoutConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; access?: string }>;
}) {
  const params = await searchParams;
  const user = await getSessionUser();
  return (
    <div className="mx-auto max-w-4xl px-4 pt-6 sm:px-6 lg:px-8">
      <CheckoutConfirmation
        accountId={user?.id ?? null}
        orderId={params.order ?? null}
        accessToken={params.access ?? null}
      />
    </div>
  );
}
