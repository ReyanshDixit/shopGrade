import Link from "next/link";

const shopLinks = [
  { href: "/products", label: "All products" },
  { href: "/products?sort=newest", label: "New arrivals" },
  { href: "/products?sort=rating", label: "Top rated" },
  { href: "/products?tag=deal", label: "Deals" },
];

const companyLinks = [
  { href: "/#why-shopgrade", label: "Why shopGrade" },
  { href: "/privacy", label: "Privacy policy" },
  { href: "/terms", label: "Terms of service" },
  { href: "/account", label: "Track orders" },
];

export function Footer() {
  return (
    <footer className="mt-24 bg-forest text-cream">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
        <div className="max-w-sm">
          <p className="font-display text-2xl font-extrabold tracking-[-0.04em]">
            shop<span className="text-lime">Grade</span>
          </p>
          <p className="mt-4 text-sm leading-6 text-cream/75">
            Everyday goods, graded better. Thousands of products from verified
            sellers, honest prices, and delivery you can count on.
          </p>
          <p className="mt-6 text-xs leading-5 text-cream/55">
            Secure payments processed by Stripe. Prices include GST. Demo
            storefront — see policies for details.
          </p>
        </div>
        <div>
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.14em] text-lime">
            Shop
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            {shopLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="text-cream/80 transition-colors hover:text-white">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.14em] text-lime">
            Company
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            {companyLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="text-cream/80 transition-colors hover:text-white">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.14em] text-lime">
            Support
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm text-cream/80">
            <li>Mon–Sat, 9am–7pm IST</li>
            <li>
              <a href="mailto:support@shopgrade.example" className="transition-colors hover:text-white">
                support@shopgrade.example
              </a>
            </li>
            <li>7-day returns on unused items</li>
            <li>GST-compliant invoices</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-xs text-cream/55 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>© {new Date().getFullYear()} shopGrade. All rights reserved.</p>
          <p>Built for scale with Next.js, PostgreSQL, Redis, Meilisearch and Stripe.</p>
        </div>
      </div>
    </footer>
  );
}
