import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How ShopGrade collects, uses, stores and protects your personal data.",
};

const sections = [
  {
    title: "What we collect",
    body: [
      "Account details: your name, email address and a securely hashed password (Argon2id) when you register. If you sign in with Google, we receive your name and email address.",
      "Order details: delivery addresses, phone number, order contents, and payment status. Card details are entered on Stripe's hosted checkout and never touch ShopGrade servers.",
      "Usage data: essential cookies for sign-in sessions and your cart. No third-party analytics integration is currently configured.",
    ],
  },
  {
    title: "How we use data",
    body: [
      "To create and secure your account, process and deliver orders, send transactional emails about your orders, prevent fraud and abuse, and comply with tax and legal obligations.",
      "We do not sell your personal data. We share it only with service providers who help us run the store (payment processing, email delivery, hosting and storage) under appropriate safeguards.",
    ],
  },
  {
    title: "Cookies and storage",
    body: [
      "Essential cookies: sg_access and sg_refresh keep you signed in; sg_cart stores an anonymous cart token for guests; sg_oauth protects the Google sign-in flow. These are required for the store to function.",
      "Optional analytics cookies are only set after you accept them in the cookie banner. You can change your choice at any time by clearing this site's data in your browser.",
    ],
  },
  {
    title: "Retention and security",
    body: [
      "Account and order records are kept while your account is active and afterwards only as long as required for accounting, tax and dispute resolution.",
      "Passwords are hashed with Argon2id, sessions use short-lived access tokens and rotating refresh tokens stored as hashes, sensitive endpoints are rate limited, and traffic is encrypted in transit. No method of transmission is completely secure, but we work hard to protect your data.",
    ],
  },
  {
    title: "Your rights",
    body: [
      "You can request access to, correction of, or deletion of your personal data, and you can object to optional analytics at any time. Email support@shopgrade.example and we will respond within a reasonable period.",
      "If you are in India, you may also contact us with questions about how we handle your information under applicable data protection law.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 sm:px-6">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Legal</p>
      <h1 className="mt-2 font-display text-4xl font-extrabold tracking-[-0.04em] sm:text-5xl">
        Privacy policy
      </h1>
      <p className="mt-3 text-sm text-muted">Last updated: 29 December 2026</p>
      <p className="mt-4 rounded-2xl bg-[#fbefd2] p-4 text-sm text-[#6d4a0d]" role="note">
        Development template only. Review and replace with the operator&apos;s actual data practices and legal requirements before launch.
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
            Questions about this policy? Email{" "}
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
