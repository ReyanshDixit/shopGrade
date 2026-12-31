import Link from "next/link";

const shopLinks = [
  { href: "/products", label: "All products" },
  { href: "/products?tag=deal", label: "Deals" },
  { href: "/products?sort=newest", label: "New arrivals" },
  { href: "/products?category=electronics", label: "Electronics" },
  { href: "/products?category=fashion", label: "Fashion" },
  { href: "/products?category=home-kitchen", label: "Home & Kitchen" },
];

const helpLinks = [
  { href: "/assistant", label: "Shopping assistant" },
  { href: "/account", label: "Your orders" },
  { href: "/cart", label: "Your bag" },
  { href: "/policies", label: "All policies" },
  { href: "/policies/refund", label: "Refund policy" },
  { href: "/policies/returns", label: "Returns & exchanges" },
  { href: "/policies/shipping", label: "Shipping & delivery" },
  { href: "/policies/payments", label: "Payments & COD" },
  { href: "/policies/faq", label: "FAQ" },
  { href: "/policies/privacy", label: "Privacy policy" },
  { href: "/policies/terms", label: "Terms of service" },
];

export function Footer() {
  return (
    <footer className="mt-20 border-t border-[#e6e1d6] bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr] lg:px-8">
        <div className="max-w-sm">
          <div className="flex items-center gap-2">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-forest font-display text-lg font-extrabold text-lime"
              aria-hidden="true"
            >
              S
            </span>
            <span className="font-display text-2xl font-extrabold tracking-[-0.04em] text-ink">
              ShopGrade
            </span>
          </div>
          <p className="mt-4 text-sm leading-6 text-muted">
            Everyday products from the brands you know, with clear prices and a
            bag that just works.
          </p>
        </div>
        <div>
          <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-moss">
            Shop
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            {shopLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="text-ink/75 transition-colors hover:text-ink">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-moss">
            Help
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            {helpLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="text-ink/75 transition-colors hover:text-ink">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-moss">
            About this demo catalog
          </h2>
          <p className="mt-4 text-sm leading-6 text-muted">
            Product names, brands and images come from documented public
            datasets, adapted for this demo. Prices, discounts, ratings and
            stock are simulated in INR and are not supplier-authoritative.
          </p>
          <p className="mt-3 text-xs leading-5 text-muted/80">
            Product data:{" "}
            <a
              href="https://amazon-berkeley-objects.s3.amazonaws.com/index.html"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-moss/40 underline-offset-2 hover:text-ink"
            >
              Amazon Berkeley Objects
            </a>{" "}
            (CC BY 4.0) and{" "}
            <a
              href="https://dummyjson.com/docs/products"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-moss/40 underline-offset-2 hover:text-ink"
            >
              DummyJSON
            </a>{" "}
            (MIT). Payments run through Stripe or Razorpay test mode when
            configured, plus Cash on Delivery.
          </p>
        </div>
      </div>
      <div className="border-t border-[#e6e1d6]">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>© {new Date().getFullYear()} ShopGrade. All rights reserved.</p>
          <p>
            Demo storefront · simulated prices and stock ·{" "}
            <Link href="/policies" className="underline-offset-2 hover:text-ink hover:underline">
              Policies & help
            </Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
