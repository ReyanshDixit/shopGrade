import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { requirePageUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Your ShopGrade dashboard with order shortcuts and Grade, the ShopGrade Concierge.",
};

export default async function DashboardPage() {
  const user = await requirePageUser("/dashboard");
  const firstName = user.name.split(" ")[0] || "there";

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2">
        <span className="text-xs font-bold uppercase tracking-[0.14em] text-moss">Dashboard</span>
        <h1 className="font-display text-3xl font-extrabold tracking-[-0.04em] sm:text-4xl">
          Welcome, {firstName}
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-muted">
          You are signed in as <span className="font-semibold text-ink">{user.email}</span> with the{" "}
          <span className="font-semibold text-ink">{user.role.toLowerCase()}</span> role.
        </p>
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link
          href="/assistant"
          className="group rounded-3xl border border-[#e6e1d6] bg-white p-6 transition-colors hover:border-moss focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2"
        >
          <Sparkles className="h-5 w-5 text-moss" aria-hidden="true" />
          <h2 className="mt-4 font-display text-xl font-bold tracking-[-0.02em]">Ask Grade</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Search fashion for Men, Women, Boys and Girls, estimate delivery, or place a demo order
            with status demo_placed.
          </p>
          <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-moss">
            Open Grade <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </Link>

        <Link
          href="/account"
          className="group rounded-3xl border border-[#e6e1d6] bg-white p-6 transition-colors hover:border-moss focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2"
        >
          <UserRound className="h-5 w-5 text-moss" aria-hidden="true" />
          <h2 className="mt-4 font-display text-xl font-bold tracking-[-0.02em]">Your account</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            View your real order history, track demo orders and manage your profile.
          </p>
          <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-moss">
            Open account <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </Link>
      </div>

      {user.role === "ADMIN" || user.role === "SELLER" ? (
        <div className="mt-4 flex flex-col gap-3 rounded-3xl border border-[#e6e1d6] bg-cream p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 text-moss" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-bold tracking-[-0.02em]">Management</h2>
              <p className="text-sm text-muted">
                Your role can open the admin workspace. Access is enforced on the server.
              </p>
            </div>
          </div>
          <Link
            href="/admin"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-cream"
          >
            Open admin <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      ) : null}
    </div>
  );
}
