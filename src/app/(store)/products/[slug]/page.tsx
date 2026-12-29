import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronRight, Star } from "lucide-react";
import { ProductGallery } from "@/components/store/product-gallery";
import { AddToCart } from "@/components/store/add-to-cart";
import { ProductCard } from "@/components/store/product-card";
import { Badge } from "@/components/ui/badge";
import {
  getProductBySlug,
  getRelatedProducts,
  type ProductCardDto,
  type ProductDetailDto,
} from "@/lib/services/product-service";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

async function loadProduct(slug: string): Promise<ProductDetailDto | null> {
  try {
    return await getProductBySlug(slug);
  } catch (error) {
    logger.warn(
      { slug, err: error instanceof Error ? error.message : String(error) },
      "product detail load failed",
    );
    return null;
  }
}

async function loadRelated(product: ProductDetailDto): Promise<ProductCardDto[]> {
  try {
    return await getRelatedProducts(product.category.id, product.id, 4);
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = await loadProduct(slug);
  if (!product) return { title: "Product not found" };
  return {
    title: product.name,
    description: product.description.slice(0, 158),
    openGraph: {
      title: product.name,
      description: product.description.slice(0, 158),
      images: product.image ? [{ url: product.image, alt: product.imageAlt }] : undefined,
    },
  };
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const product = await loadProduct(slug);
  if (!product) notFound();
  const related = await loadRelated(product);
  const specEntries = Object.entries(product.specs);
  const rating = Number(product.rating);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs font-medium text-muted">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <Link href="/products" className="hover:text-ink">
          Shop
        </Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <Link
          href={`/products?category=${encodeURIComponent(product.category.slug)}`}
          className="hover:text-ink"
        >
          {product.category.name}
        </Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="truncate text-ink">{product.name}</span>
      </nav>

      <div className="mt-6 grid items-start gap-10 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
        <ProductGallery images={product.images} name={product.name} />

        <div className="flex flex-col gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="green">{product.brand}</Badge>
              <Badge tone="neutral">{product.category.name}</Badge>
              <Badge tone={product.catalogSource === "SUPPLIER" ? "green" : "amber"}>
                {product.catalogSource === "DEMO"
                  ? "Simulation: not real catalog data"
                  : product.catalogSource === "SUPPLIER"
                    ? "Supplier feed"
                    : "Unverified catalog"}
              </Badge>
              {product.tags.slice(0, 3).map((tag) => (
                <Link key={tag} href={`/products?tag=${encodeURIComponent(tag)}`}>
                  <Badge tone="lime">#{tag}</Badge>
                </Link>
              ))}
            </div>
            <h1 className="mt-4 font-display text-3xl font-extrabold leading-[1.05] tracking-[-0.04em] sm:text-4xl lg:text-[2.75rem]">
              {product.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              {product.reviewCount > 0 ? (
                <>
                  <span className="inline-flex items-center gap-1 font-semibold text-ink">
                    <Star className="h-4 w-4 fill-[#e7a93b] text-[#e7a93b]" aria-hidden="true" />
                    {rating.toFixed(1)}
                  </span>
                  <span className="text-muted">
                    {product.reviewCount.toLocaleString("en-IN")} ratings
                  </span>
                </>
              ) : null}
              <span className="text-muted">·</span>
              {product.catalogSource !== "SUPPLIER" ? (
                <span className="font-semibold text-muted">
                  Inventory not verified
                </span>
              ) : product.inStock ? (
                <span className="font-semibold text-moss">
                  In stock ({product.totalAvailable} available)
                </span>
              ) : (
                <span className="font-semibold text-berry">Out of stock</span>
              )}
            </div>
          </div>

          <AddToCart
            variants={product.variants}
            currency={product.currency}
            canPurchase={product.catalogSource === "SUPPLIER"}
          />

          <section className="rounded-[28px] bg-white p-6">
            <h2 className="font-display text-lg font-bold tracking-[-0.025em]">
              About this product
            </h2>
            <p className="mt-3 whitespace-pre-line text-sm leading-7 text-ink/80">
              {product.description}
            </p>
          </section>

          {specEntries.length > 0 ? (
            <section className="rounded-[28px] bg-white p-6">
              <h2 className="font-display text-lg font-bold tracking-[-0.025em]">
                Specifications
              </h2>
              <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {specEntries.map(([key, value]) => (
                  <div key={key} className="flex justify-between gap-4 border-b border-line pb-3 text-sm">
                    <dt className="text-muted">{key}</dt>
                    <dd className="text-right font-semibold text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          <section className="rounded-[28px] bg-white p-6">
            <h2 className="font-display text-lg font-bold tracking-[-0.025em]">
              Order estimate
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm leading-6 text-ink/80">
              <li>Checkout currently estimates shipping using a fixed ₹79 fee below ₹999.</li>
              <li>The 18% tax estimate is a demo calculation, not a tax determination.</li>
              <li>Shipping and returns are not connected to a live carrier or returns service.</li>
            </ul>
          </section>
        </div>
      </div>

      {related.length > 0 ? (
        <section className="mt-24">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">
                You may also like
              </p>
              <h2 className="mt-2 font-display text-3xl font-extrabold tracking-[-0.035em]">
                More from {product.category.name}
              </h2>
            </div>
            <Link
              href={`/products?category=${encodeURIComponent(product.category.slug)}`}
              className="text-sm font-semibold text-moss hover:underline"
            >
              View category
            </Link>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
            {related.slice(0, 4).map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
