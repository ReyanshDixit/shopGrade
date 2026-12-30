import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { AccountOrders } from "@/components/store/account-orders";
import { LogoutButton } from "@/components/store/logout-button";
import { Badge } from "@/components/ui/badge";
import { requirePageUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your account",
  description: "Track your ShopGrade orders and manage your account.",
};

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string }>;
}) {
  const params = await searchParams;
  const user = await requirePageUser("/account");
  const canManage = user.role === "ADMIN" || user.role === "SELLER";

  return (
    <div className="mx-auto max-w-5xl px-4 pt-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Account</p>
          <h1 className="mt-2 font-display text-4xl font-extrabold tracking-[-0.04em]">
            Hello, {user.name.split(" ")[0]}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {user.email} · <Badge tone={user.role === "CUSTOMER" ? "neutral" : "green"}>{user.role}</Badge>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage ? (
            <Link
              href="/admin"
              className="inline-flex h-9 items-center gap-2 rounded-full bg-forest px-4 text-sm font-semibold text-white transition-colors hover:bg-moss"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Admin dashboard
            </Link>
          ) : null}
          <LogoutButton />
        </div>
      </div>

      <section className="mt-10">
        <h2 className="font-display text-2xl font-bold tracking-[-0.03em]">Your orders</h2>
        <p className="mt-1 text-sm text-muted">
          Invoices, statuses and delivery updates for every order you place.
        </p>
        <div className="mt-6">
          <AccountOrders highlightOrderId={params.order} />
        </div>
      </section>
    </div>
  );
}
