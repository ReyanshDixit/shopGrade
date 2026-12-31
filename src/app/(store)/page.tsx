import Link from "next/link";
import { ArrowRight, BadgeCheck, PackageCheck, ShieldCheck, Sparkles, Truck } from "lucide-react";
import { buttonStyles } from "@/components/ui/button";
import { ProductCard } from "@/components/store/product-card";
import { SafeImage } from "@/components/store/safe-image";
import { formatMinor } from "@/lib/money";
import {
  getFeaturedProducts,
  getNewArrivals,
  type ProductCardDto,
} from "@/lib/services/product-service";
import { searchProducts } from "@/lib/services/search-service";
import { logger } from "@/lib/logger";
import { JsonLd } from "@/components/seo/json-ld";
import { absoluteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

const DEPARTMENTS = [
  { slug: "fashion", name: "Fashion", blurb: "Clothing, footwear & accessories for the whole family", accent: "bg-[#f3e8dc]" },
  { slug: "electronics", name: "Electronics", blurb: "MacBooks, iPhones, Android, GPUs, CPUs & audio", accent: "bg-[#e3e9f5]" },
  { slug: "furniture", name: "Furniture", blurb: "Cabinets, sofas, tables, chairs & beds", accent: "bg-[#e8efe4]" },
  { slug: "home", name: "Home", blurb: "Kitchen, decor & everyday essentials", accent: "bg-[#f5ecd7]" },
] as const;

interface Rail { slug: string; products: ProductCardDto[]; total: number }
interface HomeData {
  featured: ProductCardDto[];
  newArrivals: ProductCardDto[];
  deals: ProductCardDto[];
  rails: Rail[];
  catalogTotal: number;
}

async function loadHomeData(): Promise<HomeData> {
  try {
    const [featured, newArrivals, dealsResult, catalogResult, ...railResults] = await Promise.all([
      getFeaturedProducts(12),
      getNewArrivals(8),
      searchProducts({ q: "", tag: "deal", sort: "rating", page: 1, limit: 8 }),
      searchProducts({ q: "", sort: "rating", page: 1, limit: 1 }),
      ...DEPARTMENTS.map((d) =>
        searchProducts({ q: "", category: d.slug, sort: "rating", page: 1, limit: 8 }),
      ),
    ]);
    return {
      featured,
      newArrivals,
      deals: dealsResult.products,
      catalogTotal: catalogResult.total,
      rails: DEPARTMENTS.map((d, i) => ({
        slug: d.slug,
        products: railResults[i]?.products ?? [],
        total: railResults[i]?.total ?? 0,
      })),
    };
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "home page could not load catalog data",
    );
    return { featured: [], newArrivals: [], deals: [], catalogTotal: 0, rails: DEPARTMENTS.map((d) => ({ slug: d.slug, products: [], total: 0 })) };
  }
}

const BENEFITS = [
  { icon: Truck, title: "Free delivery over ₹999", copy: "Flat ₹79 below ₹999, metro delivery in 1–2 days." },
  { icon: BadgeCheck, title: "2,000 products across 13 aisles", copy: "Fashion, electronics, grocery, furniture, home, beauty, fitness and more." },
  { icon: PackageCheck, title: "Meet Grade", copy: "Your concierge searches, compares and places orders for you." },
  { icon: ShieldCheck, title: "Secure checkout", copy: "Stock reserved at checkout, prices shown up front." },
];

function SectionHead({ eyebrow, title, href, cta }: { eyebrow: string; title: string; href: string; cta: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-moss">{eyebrow}</p>
        <h2 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.03em] text-ink sm:text-[2rem]">{title}</h2>
      </div>
      <Link href={href} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-moss hover:text-moss">
        {cta} <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  );
}

export default async function HomePage() {
  const { featured, newArrivals, deals, rails, catalogTotal } = await loadHomeData();
  const used = new Set<string>();
  const pickUnique = (list: ProductCardDto[], count: number) => {
    const picked = list.filter((p) => !used.has(p.id)).slice(0, count);
    for (const p of picked) used.add(p.id);
    return picked;
  };
  const heroProduct = pickUnique(rails.find((r) => r.slug === "electronics")?.products ?? featured, 1)[0]
    ?? pickUnique(featured, 1)[0];
  const dealProducts = pickUnique(deals, 4);
  const popularProducts = pickUnique(featured, 8);
  const arrivalProducts = pickUnique(newArrivals, 4);
  const totalProducts = catalogTotal;

  const organizationLd = {
    "@context": "https://schema.org", "@type": "Organization", name: "ShopGrade",
    url: absoluteUrl("/"),
    description:
      "ShopGrade is an India-focused online storefront with 2,000 products across 13 aisles and Grade, the ShopGrade Concierge, who searches the live catalog, estimates shipping and places demo orders grounded in real order data.",
  };
  const websiteLd = {
    "@context": "https://schema.org", "@type": "WebSite", name: "ShopGrade",
    url: absoluteUrl("/"), inLanguage: "en-IN",
    potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${absoluteUrl("/products")}?q={search_term_string}` }, "query-input": "required name=search_term_string" },
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-4 pt-5 sm:px-6 lg:px-8 lg:pt-8">
      <JsonLd data={[organizationLd, websiteLd]} />

      {/* Hero */}
      <section className="relative overflow-hidden rounded-[2rem] bg-forest text-cream shadow-soft">
        <div className="grain pointer-events-none absolute inset-0 opacity-30" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-lime/25 blur-3xl" aria-hidden="true" />
        <div className="relative grid gap-10 p-7 sm:p-12 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:p-16">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-cream/25 bg-white/10 px-3.5 py-1.5 text-xs font-bold tracking-wide">
              <Sparkles className="h-3.5 w-3.5 text-lime" aria-hidden="true" />
              {totalProducts > 0 ? `${totalProducts.toLocaleString("en-IN")} products across 13 aisles` : "2,000 products across 13 aisles"}
            </span>
            <h1 className="mt-6 max-w-xl font-display text-[2.6rem] font-extrabold leading-[1.02] tracking-[-0.04em] sm:text-6xl">
              Everything you love, <span className="text-lime">beautifully graded.</span>
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-cream/80">
              From fashion and the latest electronics to furniture, home, grocery, beauty and more —
              clear prices, real variants, and Grade, your concierge, to find exactly the right piece.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/products?category=electronics" className={buttonStyles({ variant: "primary", size: "lg", className: "rounded-full bg-lime text-ink hover:bg-lime/90" })}>
                Shop Electronics <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href="/products?category=fashion" className={buttonStyles({ variant: "secondary", size: "lg", className: "rounded-full border border-cream/30 bg-transparent text-cream hover:bg-white/10" })}>
                Explore Fashion
              </Link>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-cream/75">
              <li className="inline-flex items-center gap-1.5"><Truck className="h-4 w-4 text-lime" aria-hidden="true" /> Free delivery over ₹999</li>
              <li className="inline-flex items-center gap-1.5"><BadgeCheck className="h-4 w-4 text-lime" aria-hidden="true" /> Grade helps with choices, delivery & orders</li>
            </ul>
          </div>
          <div className="mx-auto w-full max-w-sm">
            {heroProduct ? (
              <Link href={`/products/${heroProduct.slug}`} className="group block overflow-hidden rounded-3xl bg-white p-4 text-ink shadow-soft transition-transform duration-300 hover:-translate-y-1">
                <span className="block aspect-square overflow-hidden rounded-2xl bg-[#f7f7f5]">
                  <SafeImage src={heroProduct.image} alt={heroProduct.imageAlt} loading="eager" fetchPriority="high" className="h-full w-full object-contain p-4 transition-transform duration-300 group-hover:scale-[1.04]" />
                </span>
                <span className="mt-4 block text-[11px] font-bold uppercase tracking-[0.14em] text-moss">Featured · {heroProduct.brand}</span>
                <span className="mt-1 line-clamp-2 block font-display text-lg font-bold leading-snug">{heroProduct.name}</span>
                <span className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold tracking-tight">{formatMinor(heroProduct.priceMinor, heroProduct.currency)}</span>
                  {heroProduct.compareAtPriceMinor ? <span className="text-sm text-muted line-through">{formatMinor(heroProduct.compareAtPriceMinor, heroProduct.currency)}</span> : null}
                </span>
              </Link>
            ) : (
              <div className="flex aspect-square items-center justify-center rounded-3xl border border-dashed border-cream/30 p-8 text-center text-sm text-cream/70">
                No active products yet. Run the catalog import to populate the storefront.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Departments */}
      <section aria-label="Departments" className="mt-12">
        <SectionHead eyebrow="Departments" title="Shop by department" href="/products" cta="View all products" />
        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {DEPARTMENTS.map((dept) => {
            const rail = rails.find((r) => r.slug === dept.slug);
            const img = rail?.products[0];
            return (
              <Link key={dept.slug} href={`/products?category=${dept.slug}`} className="group overflow-hidden rounded-3xl border border-line bg-white transition-all duration-300 hover:-translate-y-1 hover:shadow-card">
                <div className={`aspect-[4/3] ${dept.accent} p-5`}>
                  {img ? (
                    <SafeImage src={img.image} alt={img.imageAlt} className="h-full w-full rounded-2xl bg-white object-contain p-3 transition-transform duration-300 group-hover:scale-[1.04]" />
                  ) : null}
                </div>
                <div className="p-5">
                  <h3 className="font-display text-lg font-extrabold tracking-tight text-ink">{dept.name}</h3>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">{dept.blurb}</p>
                  <p className="mt-3 inline-flex items-center gap-1 text-sm font-bold text-moss">
                    {rail && rail.total > 0 ? `${rail.total.toLocaleString("en-IN")} products` : "Shop now"}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Benefits */}
      <section aria-label="Store benefits" className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {BENEFITS.map((item) => (
          <div key={item.title} className="flex items-start gap-3 rounded-2xl border border-line bg-white p-4">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cream text-moss">
              <item.icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-ink">{item.title}</h2>
              <p className="mt-0.5 text-xs leading-5 text-muted">{item.copy}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Curated department rails */}
      {rails.filter((r) => r.products.length > 0).map((rail) => {
        const dept = DEPARTMENTS.find((d) => d.slug === rail.slug)!;
        const items = rail.products.filter((p) => p.id !== heroProduct?.id).slice(0, 4);
        if (items.length === 0) return null;
        return (
          <section key={rail.slug} className="mt-16">
            <SectionHead eyebrow={dept.name} title={`Top in ${dept.name}`} href={`/products?category=${dept.slug}`} cta={`All ${dept.name}`} />
            <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
              {items.map((product) => <ProductCard key={product.id} product={product} />)}
            </div>
          </section>
        );
      })}

      {dealProducts.length > 0 ? (
        <section className="mt-16 rounded-[2rem] bg-cream p-6 sm:p-10">
          <SectionHead eyebrow="Price drops" title="Deals worth a look" href="/products?tag=deal" cta="All deals" />
          <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
            {dealProducts.map((product) => <ProductCard key={product.id} product={product} />)}
          </div>
        </section>
      ) : null}

      <section className="mt-16">
        <SectionHead eyebrow="Catalog" title="Popular picks" href="/products?sort=rating" cta="Browse top rated" />
        {popularProducts.length > 0 ? (
          <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
            {popularProducts.map((product, i) => <ProductCard key={product.id} product={product} priority={i < 4} />)}
          </div>
        ) : (
          <div className="mt-6 rounded-2xl border border-line bg-white p-8 text-sm text-muted">No active products are available yet.</div>
        )}
      </section>

      {arrivalProducts.length > 0 ? (
        <section className="mt-16">
          <SectionHead eyebrow="Just in" title="New arrivals" href="/products?sort=newest" cta="See what's new" />
          <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
            {arrivalProducts.map((product) => <ProductCard key={product.id} product={product} />)}
          </div>
        </section>
      ) : null}
    </div>
  );
}
