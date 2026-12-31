import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronRight, Info } from "lucide-react";
import { ProductGallery } from "@/components/store/product-gallery";
import { AddToCart } from "@/components/store/add-to-cart";
import { ProductCard } from "@/components/store/product-card";
import { RatingStars } from "@/components/store/rating-stars";
import { catalogSourceLabel } from "@/lib/catalog/source";
import {
  getProductBySlug,
  getRelatedProducts,
  type ProductCardDto,
  type ProductDetailDto,
} from "@/lib/services/product-service";
import { logger } from "@/lib/logger";
import { JsonLd } from "@/components/seo/json-ld";
import { absoluteUrl } from "@/lib/seo";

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
  const description = (product.description || `${product.name} by ${product.brand} at ShopGrade.`).slice(0, 158);
  return {
    title: product.name,
    description,
    keywords: [
      product.name,
      product.brand,
      product.category.name,
      `${product.brand} ${product.name}`,
      ...Object.values(product.specs).slice(0, 4),
    ],
    alternates: { canonical: `/products/${product.slug}` },
    openGraph: {
      title: `${product.name} · ShopGrade`,
      description,
      type: "website",
      url: `/products/${product.slug}`,
      images: product.image ? [{ url: product.image, alt: product.imageAlt }] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: `${product.name} · ShopGrade`,
      description,
      images: product.image ? [product.image] : undefined,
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
  const productLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description.slice(0, 400),
    image: product.images.map((image) => image.url).slice(0, 4),
    brand: { "@type": "Brand", name: product.brand },
    sku: product.variants[0]?.sku ?? product.id,
    category: product.category.name,
    url: absoluteUrl(`/products/${product.slug}`),
    ...(product.reviewCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: product.rating,
            reviewCount: product.reviewCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    ...(product.purchasable
      ? {
          offers: {
            "@type": "Offer",
            url: absoluteUrl(`/products/${product.slug}`),
            priceCurrency: product.currency,
            price: (product.priceMinor / 100).toFixed(2),
            availability: product.inStock
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
            itemCondition: "https://schema.org/NewCondition",
            seller: { "@type": "Organization", name: "ShopGrade" },
          },
        }
      : {}),
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <JsonLd data={productLd} />
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1 text-xs font-medium text-muted"
      >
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

      <div className="mt-6 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
        <div className="lg:sticky lg:top-28">
          <ProductGallery images={product.images} name={product.name} />
        </div>

        <div className="flex flex-col gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-[0.08em]">
              <Link
                href={`/products?brand=${encodeURIComponent(product.brand)}`}
                className="text-moss hover:underline"
              >
                {product.brand}
              </Link>
              <span className="text-muted/50" aria-hidden="true">
                /
              </span>
              <Link
                href={`/products?category=${encodeURIComponent(product.category.slug)}`}
                className="text-muted hover:text-ink"
              >
                {product.category.name}
              </Link>
            </div>
            <h1 className="mt-3 font-display text-3xl font-extrabold leading-[1.08] tracking-[-0.04em] sm:text-4xl">
              {product.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <RatingStars rating={product.rating} reviewCount={product.reviewCount} size="md" />
              {product.inStock ? (
                <span className="font-semibold text-moss">
                  In stock ({product.totalAvailable} available)
                </span>
              ) : (
                <span className="font-semibold text-berry">Out of stock</span>
              )}
            </div>
            {product.tags.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {product.tags.slice(0, 4).map((tag) => (
                  <Link
                    key={tag}
                    href={`/products?tag=${encodeURIComponent(tag)}`}
                    className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-ink/75 shadow-[inset_0_0_0_1px_#e6e1d6] transition-colors hover:bg-cream"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>

          <AddToCart
            variants={product.variants}
            currency={product.currency}
            canPurchase={product.purchasable}
          />

          <div className="flex items-start gap-2.5 rounded-xl bg-[#f1eee6] px-4 py-3 text-xs leading-5 text-muted">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
            <p>
              <span className="font-semibold text-ink">
                {catalogSourceLabel(product.catalogSource)}.
              </span>{" "}
              {product.catalogSource === "DEMO"
                ? "Product name, brand and image come from a documented public dataset. Price, discount, ratings and stock are simulated for this demo and are not supplier-authoritative."
                : product.catalogSource === "SUPPLIER"
                  ? "Listing data comes from an identified supplier feed."
                  : "This listing has not been verified against a catalog source and cannot be purchased."}
            </p>
          </div>

          <section className="rounded-2xl border border-[#e6e1d6] bg-white p-5 sm:p-6">
            <h2 className="font-display text-lg font-bold tracking-[-0.025em]">
              About this product
            </h2>
            <p className="mt-3 whitespace-pre-line text-sm leading-7 text-ink/80">
              {product.description}
            </p>
          </section>

          {specEntries.length > 0 ? (
            <section className="rounded-2xl border border-[#e6e1d6] bg-white p-5 sm:p-6">
              <h2 className="font-display text-lg font-bold tracking-[-0.025em]">
                Specifications
              </h2>
              <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {specEntries.map(([key, value]) => (
                  <div
                    key={key}
                    className="flex justify-between gap-4 border-b border-[#efeae0] pb-3 text-sm last:border-b-0"
                  >
                    <dt className="shrink-0 text-muted">{key}</dt>
                    <dd className="text-right font-semibold text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
        </div>
      </div>

      {related.length > 0 ? (
        <section className="mt-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">
                You may also like
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-[-0.035em] sm:text-3xl">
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
          <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
            {related.slice(0, 4).map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
