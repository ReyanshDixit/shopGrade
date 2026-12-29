import Link from "next/link";
import { ArrowRight, BadgeCheck, PackageCheck, ShieldCheck, Star } from "lucide-react";
import { buttonStyles } from "@/components/ui/button";
import { ProductCard } from "@/components/store/product-card";
import { formatMinor } from "@/lib/money";
import {
  getFeaturedProducts,
  listCategories,
  type CategoryDto,
  type ProductCardDto,
} from "@/lib/services/product-service";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

async function loadHomeData(): Promise<{
  featured: ProductCardDto[];
  categories: CategoryDto[];
}> {
  try {
    const [featured, categories] = await Promise.all([
      getFeaturedProducts(8),
      listCategories(),
    ]);
    return { featured, categories };
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "home page could not load catalog data",
    );
    return { featured: [], categories: [] };
  }
}

const categoryTones = [
  "bg-[#dcefe4] text-forest",
  "bg-[#fbe8dc] text-clay",
  "bg-[#e8e4f6] text-[#40317a]",
  "bg-[#fbefd2] text-[#7a5410]",
  "bg-[#f9dfe5] text-berry",
  "bg-[#dcecf5] text-[#1b5677]",
];

export default async function HomePage() {
  const { featured, categories } = await loadHomeData();
  const heroProduct = featured[0];

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-10">
      <section className="relative overflow-hidden rounded-[36px] bg-forest text-cream">
        <div className="grain pointer-events-none absolute inset-0 opacity-30" aria-hidden="true" />
        <div className="relative grid gap-10 p-8 sm:p-12 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:p-16">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-xs font-semibold tracking-[0.02em] text-lime">
              New season · 12,000+ curated SKUs
            </span>
            <h1 className="mt-6 max-w-2xl font-display text-5xl font-extrabold leading-[0.96] tracking-[-0.045em] text-white sm:text-6xl lg:text-7xl">
              Everyday goods, graded better.
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-cream/80">
              Thoughtfully sourced essentials from verified sellers — honest prices,
              live stock counts, and delivery that shows up when it says it will.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/products?sort=rating" className={buttonStyles({ variant: "accent", size: "lg" })}>
                Shop bestsellers
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href="#categories" className={buttonStyles({ variant: "secondary", size: "lg" })}>
                Explore categories
              </Link>
            </div>
            <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4">
              {[
                { value: "12k+", label: "Graded products" },
                { value: "24h", label: "Dispatch window" },
                { value: "7 days", label: "Easy returns" },
              ].map((stat) => (
                <div key={stat.label}>
                  <dt className="sr-only">{stat.label}</dt>
                  <dd className="font-display text-2xl font-extrabold tracking-[-0.03em] text-lime sm:text-3xl">
                    {stat.value}
                  </dd>
                  <dd className="mt-1 text-xs text-cream/65">{stat.label}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="relative mx-auto w-full max-w-sm lg:max-w-md">
            <div className="absolute -right-6 -top-6 h-28 w-28 rounded-full bg-lime/90" aria-hidden="true" />
            <div className="relative overflow-hidden rounded-[32px] bg-cream shadow-soft">
              <div className="aspect-[4/5] w-full bg-sand">
                {heroProduct?.image ? (
                  <img
                    src={heroProduct.image}
                    alt={heroProduct.imageAlt}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-display text-6xl font-extrabold text-moss/30">
                    sG
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-4 p-5 text-ink">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted">Editor&apos;s pick</p>
                  <p className="mt-0.5 truncate font-display text-base font-bold tracking-[-0.02em]">
                    {heroProduct?.name ?? "The shopGrade edit"}
                  </p>
                </div>
                {heroProduct ? (
                  <span className="shrink-0 rounded-full bg-forest px-3.5 py-2 text-sm font-bold text-lime">
                    {formatMinor(heroProduct.priceMinor, heroProduct.currency)}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="absolute -bottom-5 -left-4 flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-xs font-bold text-ink shadow-card sm:-left-8">
              <Star className="h-4 w-4 fill-[#e7a93b] text-[#e7a93b]" aria-hidden="true" />
              4.8 average from verified buyers
            </div>
          </div>
        </div>
      </section>

      <section id="categories" className="mt-20 scroll-mt-28">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Browse the edit</p>
            <h2 className="mt-2 font-display text-3xl font-extrabold tracking-[-0.035em] sm:text-4xl">
              Shop by category
            </h2>
          </div>
          <Link href="/products" className="inline-flex items-center gap-1.5 text-sm font-semibold text-moss hover:underline">
            View all products
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        {categories.length > 0 ? (
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {categories.map((category, index) => (
              <Link
                key={category.id}
                href={`/products?category=${encodeURIComponent(category.slug)}`}
                className="group rounded-[28px] bg-white p-5 shadow-card transition-transform duration-200 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
              >
                <span
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl font-display text-lg font-extrabold ${categoryTones[index % categoryTones.length]}`}
                  aria-hidden="true"
                >
                  {category.name.charAt(0)}
                </span>
                <h3 className="mt-4 font-display text-base font-bold leading-tight tracking-[-0.02em]">
                  {category.name}
                </h3>
                <p className="mt-1 text-xs text-muted">{category.productCount} products</p>
              </Link>
            ))}
          </div>
        ) : (
          <div className="mt-8 rounded-[28px] bg-white p-8 text-sm text-muted">
            Categories are loading once the catalog is seeded.
          </div>
        )}
      </section>

      <section className="mt-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Loved by shoppers</p>
            <h2 className="mt-2 font-display text-3xl font-extrabold tracking-[-0.035em] sm:text-4xl">
              Top rated right now
            </h2>
          </div>
          <Link href="/products?sort=rating" className="inline-flex items-center gap-1.5 text-sm font-semibold text-moss hover:underline">
            See all top rated
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        {featured.length > 0 ? (
          <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
            {featured.map((product, index) => (
              <ProductCard key={product.id} product={product} priority={index < 2} />
            ))}
          </div>
        ) : (
          <div className="mt-8 rounded-[28px] bg-white p-8 text-sm text-muted">
            The catalog is being stocked. Check back shortly — or run the seed script if you
            are setting up shopGrade locally.
          </div>
        )}
      </section>

      <section id="why-shopgrade" className="mt-24 scroll-mt-28">
        <div className="rounded-[36px] bg-white p-8 sm:p-12 lg:p-14">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Why shopGrade</p>
            <h2 className="mt-2 font-display text-3xl font-extrabold tracking-[-0.035em] sm:text-4xl">
              Built like infrastructure. Feels like a favourite shop.
            </h2>
          </div>
          <div className="mt-10 grid gap-8 md:grid-cols-3">
            {[
              {
                icon: BadgeCheck,
                title: "Graded before listed",
                copy: "Every seller and listing is reviewed against our quality bar before it goes live in the catalog.",
              },
              {
                icon: PackageCheck,
                title: "Stock you can trust",
                copy: "Inventory is reserved atomically at checkout, so sold-out items never sneak through.",
              },
              {
                icon: ShieldCheck,
                title: "Secure by design",
                copy: "Rotating sessions, verified webhook payments, and rate limits quietly protect every order.",
              },
            ].map((item, index) => (
              <div key={item.title} className="rounded-[28px] bg-cream p-6">
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-forest text-lime">
                    <item.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="font-display text-sm font-bold text-muted/60">0{index + 1}</span>
                </div>
                <h3 className="mt-5 font-display text-xl font-bold tracking-[-0.025em]">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{item.copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
