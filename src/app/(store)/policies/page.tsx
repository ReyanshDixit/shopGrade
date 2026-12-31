import type { Metadata } from "next";
import Link from "next/link";
import { LifeBuoy, MessageCircleQuestion, ShieldCheck } from "lucide-react";
import { PolicyIndex } from "@/components/store/policy-index";
import { buttonStyles } from "@/components/ui/button";
import { groupPoliciesByCategory, listPolicies } from "@/lib/policies";

export const metadata: Metadata = {
  title: "Policies & Help",
  description:
    "ShopGrade policies for refunds, cancellations, returns, shipping, payments, accounts, privacy, cookies, warranty and frequently asked questions.",
  alternates: { canonical: "/policies" },
};

export default function PoliciesPage() {
  const policies = listPolicies();
  const groups = groupPoliciesByCategory(policies);
  const latestUpdate = policies
    .map((policy) => policy.updatedAt)
    .sort()
    .at(-1);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
      <section className="grain overflow-hidden rounded-[28px] bg-forest px-6 py-12 text-cream sm:px-10 lg:px-14 lg:py-16">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-lime">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Customer care
          </p>
          <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.05] tracking-[-0.045em] text-white sm:text-5xl">
            Policies, plainly written.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-cream/80">
            Everything about paying, delivery, returns, refunds, your account and privacy
            in one place. Our shopping assistant can answer questions from these exact documents.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              href="/assistant?q=What%20is%20your%20refund%20policy%3F"
              className={buttonStyles({ variant: "accent" })}
            >
              <MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />
              Ask the assistant
            </Link>
            <a
              href="mailto:support@shopgrade.example"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[28px] bg-white/10 px-6 text-sm font-semibold text-white transition-colors hover:bg-white/20"
            >
              <LifeBuoy className="h-4 w-4" aria-hidden="true" />
              support@shopgrade.example
            </a>
          </div>
          <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium text-cream/70">
            <span>{policies.length} policy documents</span>
            <span>Response within 24–48 business hours</span>
            {latestUpdate ? <span>Last updated {latestUpdate}</span> : null}
          </div>
        </div>
      </section>

      <div className="mt-10">
        <PolicyIndex groups={groups} />
      </div>

      <section className="mt-16 flex flex-col items-start justify-between gap-6 rounded-[28px] border border-[#e6e1d6] bg-white p-7 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-2xl font-extrabold tracking-[-0.035em]">
            Still need a hand?
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
            For order-specific help, include your order number and the email used at checkout.
            We never ask for OTPs, UPI PINs or card details.
          </p>
        </div>
        <Link href="/policies/faq" className={buttonStyles({ variant: "primary" })}>
          Read the FAQ
        </Link>
      </section>
    </div>
  );
}
