import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of service",
  description: "The terms that apply when you shop on ShopGrade.",
};

const sections = [
  {
    title: "Using ShopGrade",
    body: [
      "By creating an account or placing an order you agree to these terms. You must provide accurate account and delivery information and keep your sign-in credentials secure.",
      "You agree not to misuse the store, attempt to disrupt its operation, scrape it in ways that degrade service, or access accounts and data that are not yours.",
    ],
  },
  {
    title: "Products and pricing",
    body: [
      "Product names, brands, descriptions and images on this storefront come from documented public datasets (Amazon Berkeley Objects, CC BY 4.0, and DummyJSON, MIT) and are adapted for this demo. Prices, discounts, ratings, review counts and stock are simulated in INR and are not supplier-authoritative listings or live inventory. Unverified catalog records cannot be purchased.",
      "Checkout tax and shipping calculations are estimates for demonstration. Product tax rules, jurisdiction-specific rates and live delivery policies are not configured.",
    ],
  },
  {
    title: "Orders and payment",
    body: [
      "Checkout and payment are available only when an operator configures the required payment service. Demo orders are for demonstration only and do not represent real fulfilment of goods.",
      "Live order, payment and refund terms must be reviewed and supplied by the store operator before accepting real transactions.",
    ],
  },
  {
    title: "Delivery and returns",
    body: [
      "No live carrier, delivery promise or returns/RMA workflow is connected in this application.",
      "The store operator must provide accurate delivery and return policies before accepting real orders.",
    ],
  },
  {
    title: "Liability and changes",
    body: [
      "The store is provided on an as-available basis. To the extent permitted by law, ShopGrade is not liable for indirect or consequential losses arising from use of the store.",
      "We may update these terms as the store evolves. Material changes will be announced on this page with a new effective date.",
    ],
  },
];

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 sm:px-6">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Legal</p>
      <h1 className="mt-2 font-display text-4xl font-extrabold tracking-[-0.04em] sm:text-5xl">
        Terms of service
      </h1>
      <p className="mt-3 text-sm text-muted">Last updated: 30 December 2026</p>
      <p className="mt-4 rounded-2xl bg-[#fbefd2] p-4 text-sm text-[#6d4a0d]" role="note">
        Development template only. Replace with operator-specific, legally reviewed terms before enabling live transactions.
      </p>
      <div className="mt-8 flex flex-col gap-6">
        {sections.map((section) => (
          <section key={section.title} className="rounded-[28px] bg-white p-6 sm:p-8">
            <h2 className="font-display text-xl font-bold tracking-[-0.025em]">{section.title}</h2>
            {section.body.map((paragraph) => (
              <p key={paragraph} className="mt-3 text-sm leading-7 text-ink/80">
                {paragraph}
              </p>
            ))}
          </section>
        ))}
        <section className="rounded-[28px] bg-white p-6 sm:p-8">
          <h2 className="font-display text-xl font-bold tracking-[-0.025em]">Contact</h2>
          <p className="mt-3 text-sm leading-7 text-ink/80">
            Questions about these terms? Email{" "}
            <a href="mailto:support@shopgrade.example" className="font-semibold text-moss hover:underline">
              support@shopgrade.example
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
