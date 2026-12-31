import Link from "next/link";
import { ArrowRight, BadgeCheck, PackageCheck, ShieldCheck, Truck } from "lucide-react";
import { buttonStyles } from "@/components/ui/button";
import { ProductCard } from "@/components/store/product-card";
import { SafeImage } from "@/components/store/safe-image";
import { formatMinor } from "@/lib/money";
import {
  getFeaturedProducts,
  getNewArrivals,
  listCategories,
  type CategoryDto,
  type ProductCardDto,
} from "@/lib/services/product-service";
import { searchProducts } from "@/lib/services/search-service";
import { logger } from "@/lib/logger";
import { JsonLd } from "@/components/seo/json-ld";
import { absoluteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

interface HomeData {
  featured: ProductCardDto[];
  newArrivals: ProductCardDto[];
  deals: ProductCardDto[];
  categories: CategoryDto[];
}

async function loadHomeData(): Promise<HomeData> {
  try {
    const [featured, newArrivals, categories, dealsResult] = await Promise.all([
      getFeaturedProducts(12),
      getNewArrivals(8),
      listCategories(),
      searchProducts({ q: "", tag: "deal", sort: "rating", page: 1, limit: 8 }),
    ]);
    return {
      featured,
      newArrivals,
      deals: dealsResult.products,
      categories: categories.filter((category) => category.productCount > 0),
    };
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "home page could not load catalog data",
    );
    return { featured: [], newArrivals: [], deals: [], categories: [] };
  }
}

const BENEFITS = [
  {
    icon: Truck,
    title: "Free delivery over ₹999",
    copy: "Flat ₹79 below ₹999, with metro delivery in 1-2 days.",
  },
  {
    icon: BadgeCheck,
    title: "13 aisles, 2,000 products",
    copy: "Fashion, electronics, grocery, furniture, home, beauty, fitness and more.",
  },
  {
    icon: PackageCheck,
    title: "Meet Grade",
    copy: "Your ShopGrade Concierge finds products and places demo orders.",
  },
  {
    icon: ShieldCheck,
    title: "Secure test checkout",
    copy: "Stripe-hosted payment when configured; stock is reserved at checkout.",
  },
];

export default async function HomePage() {
  const { featured, newArrivals, deals, categories } = await loadHomeData();
  // Keep the hero, deal row, popular picks and new arrivals distinct so the home
  // page shows a wider slice of the catalog instead of repeating one product.
  const used = new Set<string>();
  const pickUnique = (list: ProductCardDto[], count: number) => {
    const picked = list.filter((product) => !used.has(product.id)).slice(0, count);
    for (const product of picked) used.add(product.id);
    return picked;
  };
  const heroProduct = pickUnique(featured, 1)[0];
  const secondaryProduct = pickUnique([...deals, ...featured], 1)[0];
  const dealProducts = pickUnique(deals, 4);
  const popularProducts = pickUnique(featured, 8);
  const arrivalProducts = pickUnique(newArrivals, 4);
  const totalProducts = categories.reduce((sum, category) => sum + category.productCount, 0);
  const topCategories = [...categories]
    .sort((a, b) => b.productCount - a.productCount)
    .slice(0, 7);

  const organizationLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "ShopGrade",
    url: absoluteUrl("/"),
    description:
      "ShopGrade is an India-focused online storefront with Grade, the ShopGrade Concierge that searches the live 2,000-product catalog, estimates shipping and places demo orders grounded in real order data.",
    contactPoint: [
      {
        "@type": "ContactPoint",
        contactType: "customer support",
        email: "support@shopgrade.example",
        availableLanguage: ["English", "Hindi"],
      },
    ],
  };
  const websiteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "ShopGrade",
    url: absoluteUrl("/"),
    inLanguage: "en-IN",
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${absoluteUrl("/products")}?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <JsonLd data={[organizationLd, websiteLd]} />
      <section className="relative overflow-hidden rounded-3xl border border-[#e6e1d6] bg-white">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-lime/50 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 left-1/3 h-72 w-72 rounded-full bg-[#dcefe4] blur-3xl"
          aria-hidden="true"
        />
        <div className="relative grid gap-10 p-6 sm:p-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:p-14">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-cream px-3.5 py-1.5 text-xs font-bold text-forest">
              {totalProducts > 0
                ? `${totalProducts.toLocaleString("en-IN")} products across ${categories.length} categories`
                : "Fashion, electronics, home and more"}
            </span>
            <h1 className="mt-5 max-w-xl font-display text-4xl font-extrabold leading-[1.02] tracking-[-0.045em] text-ink sm:text-5xl lg:text-6xl">
              Big brands. Clear prices. One easy bag.
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-muted">
              Shop fashion for Men, Women, Boys and Girls, plus electronics,
              grocery, furniture, home, beauty, fitness and more. Grade, your
              ShopGrade Concierge, helps you find the right product and
              estimates delivery before you order.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/products" className={buttonStyles({ variant: "primary", size: "lg", className: "rounded-xl" })}>
                Shop all products
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href="/products?tag=deal" className={buttonStyles({ variant: "secondary", size: "lg", className: "rounded-xl border border-[#e6e1d6]" })}>
                See today&apos;s deals
              </Link>
            </div>
            <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink/80">
              <li className="inline-flex items-center gap-1.5">
                <Truck className="h-4 w-4 text-moss" aria-hidden="true" />
                Free delivery over ₹999
              </li>
              <li className="inline-flex items-center gap-1.5">
                <BadgeCheck className="h-4 w-4 text-moss" aria-hidden="true" />
                Grade helps with sizes, delivery and demo orders
              </li>
            </ul>
          </div>

          <div className="mx-auto flex w-full max-w-sm flex-col gap-4">
            {heroProduct ? (
              <>
                <ProductCard product={heroProduct} priority />
                {secondaryProduct ? (
                  <Link
                    href={`/products/${secondaryProduct.slug}`}
                    className="flex w-full items-center gap-3 rounded-2xl border border-[#e6e1d6] bg-white p-3 shadow-[0_1px_2px_rgba(20,32,26,0.04)] transition-colors hover:border-moss focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2"
                  >
                    <span className="block h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-[#efeae0] bg-white p-1">
                      <SafeImage
                        src={secondaryProduct.image}
                        alt={secondaryProduct.imageAlt}
                        className="h-full w-full object-contain"
                      />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[11px] font-bold uppercase tracking-[0.08em] text-moss">
                        Deal pick
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-xs font-semibold leading-snug text-ink">
                        {secondaryProduct.name}
                      </span>
                      <span className="mt-1 block text-sm font-extrabold text-ink">
                        {formatMinor(secondaryProduct.priceMinor, secondaryProduct.currency)}
                      </span>
                    </span>
                  </Link>
                ) : null}
              </>
            ) : (
              <div className="flex aspect-square items-center justify-center rounded-2xl border border-dashed border-[#d9d3c6] bg-cream p-8 text-center text-sm text-muted">
                No active products yet. Run the catalog import to populate the storefront.
              </div>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Store benefits" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {BENEFITS.map((item) => (
          <div
            key={item.title}
            className="flex items-start gap-3 rounded-2xl border border-[#e6e1d6] bg-white p-4"
          >
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cream text-moss">
              <item.icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm font-bold tracking-[-0.01em] text-ink">{item.title}</h2>
              <p className="mt-0.5 text-xs leading-5 text-muted">{item.copy}</p>
            </div>
          </div>
        ))}
      </section>

      {topCategories.length > 0 ? (
        <section id="categories" className="mt-14 scroll-mt-28">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">
                Browse the aisles
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-[-0.035em] sm:text-3xl">
                Shop by category
              </h2>
            </div>
            <Link
              href="/products"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-moss hover:underline"
            >
              View all products
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {topCategories.map((category) => (
              <Link
                key={category.id}
                href={`/products?category=${encodeURIComponent(category.slug)}`}
                className="group overflow-hidden rounded-2xl border border-[#e6e1d6] bg-white transition-shadow hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2"
              >
                <div className="aspect-[5/3] bg-[#faf9f6] p-4">
                  <SafeImage
                    src={category.image}
                    alt={category.imageAlt}
                    className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.04]"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-[#efeae0] px-4 py-3">
                  <h3 className="truncate text-sm font-bold tracking-[-0.01em] text-ink">
                    {category.name}
                  </h3>
                  <span className="shrink-0 text-xs text-muted">
                    {category.productCount.toLocaleString("en-IN")}
                  </span>
                </div>
              </Link>
            ))}
            <Link
              href="/products"
              className="group flex flex-col justify-between rounded-2xl bg-forest p-5 text-white transition-colors hover:bg-moss focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-lime text-ink">
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </span>
              <span>
                <span className="block font-display text-lg font-extrabold tracking-[-0.02em]">
                  All products
                </span>
                <span className="mt-0.5 block text-xs text-cream/75">
                  {totalProducts.toLocaleString("en-IN")} items across{" "}
                  {categories.length} categories
                </span>
              </span>
            </Link>
          </div>
        </section>
      ) : null}

      {dealProducts.length > 0 ? (
        <section className="mt-14">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-berry">
                Price drops
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-[-0.035em] sm:text-3xl">
                Deals worth a look
              </h2>
            </div>
            <Link
              href="/products?tag=deal"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-moss hover:underline"
            >
              All deals
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
            {dealProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="mt-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Catalog</p>
            <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-[-0.035em] sm:text-3xl">
              Popular picks
            </h2>
          </div>
          <Link
            href="/products?sort=rating"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-moss hover:underline"
          >
            Browse top rated
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        {popularProducts.length > 0 ? (
          <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
            {popularProducts.map((product, index) => (
              <ProductCard key={product.id} product={product} priority={index < 4} />
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-2xl border border-[#e6e1d6] bg-white p-8 text-sm text-muted">
            No active products are available yet.
          </div>
        )}
      </section>

      {arrivalProducts.length > 0 ? (
        <section className="mt-14">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Just in</p>
              <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-[-0.035em] sm:text-3xl">
                New arrivals
              </h2>
            </div>
            <Link
              href="/products?sort=newest"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-moss hover:underline"
            >
              See what&apos;s new
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
            {arrivalProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
