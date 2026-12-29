import Link from "next/link";

const shopLinks = [
  { href: "/products", label: "All products" },
  { href: "/products?sort=newest", label: "New arrivals" },
  { href: "/products?category=electronics", label: "Electronics" },
  { href: "/products?category=fashion", label: "Fashion" },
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
            Product source labels distinguish simulated data, unverified listings and supplier-feed records.
          </p>
          <p className="mt-6 text-xs leading-5 text-cream/55">
            The seeded catalog is synthetic. Tax, shipping, fulfillment and returns are not live integrations.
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
            Before launch
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm text-cream/80">
            <li>Provide an authoritative supplier catalog</li>
            <li>Configure tax and shipping policies</li>
            <li>Publish reviewed legal and support details</li>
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
