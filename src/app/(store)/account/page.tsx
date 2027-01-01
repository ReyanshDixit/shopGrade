import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ShieldCheck } from "lucide-react";
import { AccountAddresses } from "@/components/store/account-addresses";
import { AccountOrders } from "@/components/store/account-orders";
import { AccountSecurity } from "@/components/store/account-security";
import { LogoutButton } from "@/components/store/logout-button";
import { Badge } from "@/components/ui/badge";
import { requirePageUser } from "@/lib/auth/session";
import { getAccountProfile } from "@/lib/services/account-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your account",
  description: "Track your ShopGrade orders and manage your account.",
};

const ROLE_LABELS: Record<string, string> = {
  CUSTOMER: "Customer",
  SELLER: "Seller",
  ADMIN: "Administrator",
};

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SG";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; verified?: string }>;
}) {
  const params = await searchParams;
  const session = await requirePageUser("/account");
  const profile = await getAccountProfile(session.id);
  if (!profile) redirect("/login");

  const canManage = profile.role === "ADMIN" || profile.role === "SELLER";
  const firstName = profile.name.trim().split(/\s+/)[0] || profile.name;
  const memberSince = new Date(profile.createdAt).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-16 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Account</p>
          <h1 className="mt-2 font-display text-4xl font-extrabold tracking-[-0.04em]">
            Hello, {firstName}
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            <span className="break-all">{profile.email}</span>
            <span aria-hidden="true">·</span>
            <Badge tone={profile.role === "CUSTOMER" ? "neutral" : "green"}>
              {ROLE_LABELS[profile.role] ?? profile.role}
            </Badge>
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
      </header>

      {params.verified === "1" ? (
        <div
          role="status"
          className="mt-6 rounded-2xl bg-[#dcefe4] px-4 py-3 text-sm font-medium text-forest"
        >
          Your email address is verified.
        </div>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
        <div className="flex min-w-0 flex-col gap-10">
          <section aria-labelledby="orders-heading">
            <h2 id="orders-heading" className="font-display text-2xl font-bold tracking-[-0.03em]">
              Order history
            </h2>
            <p className="mt-1 text-sm text-muted">
              Invoices, statuses and delivery updates for every order you place.
            </p>
            <div className="mt-5">
              <AccountOrders key={session.id} accountId={session.id} highlightOrderId={params.order} />
            </div>
          </section>

          <AccountAddresses />
        </div>

        <aside className="flex min-w-0 flex-col gap-8">
          <section
            aria-labelledby="profile-heading"
            className="rounded-[28px] bg-white p-5 shadow-card sm:p-6"
          >
            <h2 id="profile-heading" className="sr-only">
              Profile
            </h2>
            <div className="flex items-center gap-4">
              <span
                aria-hidden="true"
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-forest font-display text-lg font-extrabold text-lime"
              >
                {initialsFor(profile.name)}
              </span>
              <div className="min-w-0">
                <p className="truncate font-display text-xl font-bold tracking-[-0.025em]">
                  {profile.name}
                </p>
                <p className="truncate text-sm text-muted">{profile.email}</p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Badge tone={profile.role === "CUSTOMER" ? "neutral" : "green"}>
                {ROLE_LABELS[profile.role] ?? profile.role}
              </Badge>
              <Badge tone={profile.emailVerified ? "green" : "amber"}>
                {profile.emailVerified ? "Email verified" : "Email not verified"}
              </Badge>
            </div>

            {!profile.emailVerified ? (
              <p className="mt-4 rounded-2xl bg-[#fbefd2] px-4 py-3 text-xs font-medium text-[#6d4a0d]">
                Verify your email to secure your account and receive order updates. Use the resend
                option under Security.
              </p>
            ) : null}

            <dl className="mt-5 flex flex-col gap-3 border-t border-line pt-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-muted">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                  Member since
                </dt>
                <dd className="font-medium text-ink">{memberSince}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Sign-in method</dt>
                <dd className="font-medium text-ink">
                  {profile.hasPassword ? "Email and password" : "Google"}
                </dd>
              </div>
            </dl>
          </section>

          <AccountSecurity
            email={profile.email}
            emailVerified={profile.emailVerified}
            hasPassword={profile.hasPassword}
          />
        </aside>
      </div>
    </div>
  );
}
