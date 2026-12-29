import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of service",
  description: "The terms that apply when you shop on shopGrade.",
};

const sections = [
  {
    title: "Using shopGrade",
    body: [
      "By creating an account or placing an order you agree to these terms. You must provide accurate account and delivery information and keep your sign-in credentials secure.",
      "You agree not to misuse the store, attempt to disrupt its operation, scrape it in ways that degrade service, or access accounts and data that are not yours.",
    ],
  },
  {
    title: "Products and pricing",
    body: [
      "We work hard to describe products accurately, including specifications, stock levels and prices. Occasional errors can happen. If a pricing or availability error affects your order, we will contact you and may cancel and refund the affected order.",
      "All prices are listed in Indian Rupees (INR) and include GST. Delivery is free on orders over ₹999; a flat ₹79 delivery fee applies to smaller orders.",
    ],
  },
  {
    title: "Orders and payment",
    body: [
      "When you start checkout we place a temporary reservation on the stock in your cart. Reservations expire after the checkout window if payment is not completed, and the items are released back to the catalog.",
      "Payments are processed securely by Stripe. An order is confirmed only after Stripe verifies the payment. If an order is cancelled after payment, we automatically issue a full refund.",
    ],
  },
  {
    title: "Delivery and returns",
    body: [
      "Orders are normally dispatched within 24 hours on business days. Delivery timelines depend on your location and the carrier.",
      "You may return unused items in their original packaging within 7 days of delivery. Refunds are issued to the original payment method after the returned item is received and inspected.",
    ],
  },
  {
    title: "Liability and changes",
    body: [
      "The store is provided on an as-available basis. To the extent permitted by law, shopGrade is not liable for indirect or consequential losses arising from use of the store.",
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
      <p className="mt-3 text-sm text-muted">Last updated: 29 December 2026</p>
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
