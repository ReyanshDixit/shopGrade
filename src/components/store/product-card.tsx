import Link from "next/link";
import { formatMinor } from "@/lib/money";
import type { ProductCardDto } from "@/lib/services/product-service";
import { RatingStars } from "@/components/store/rating-stars";
import { SafeImage } from "@/components/store/safe-image";
import { QuickAddButton } from "@/components/store/quick-add-button";

export function ProductCard({
  product,
  priority = false,
}: {
  product: ProductCardDto;
  priority?: boolean;
}) {
  const discount =
    product.compareAtPriceMinor && product.compareAtPriceMinor > product.priceMinor
      ? Math.round(
          ((product.compareAtPriceMinor - product.priceMinor) / product.compareAtPriceMinor) * 100,
        )
      : null;

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-white shadow-[0_1px_2px_rgba(20,32,26,0.04)] transition-all duration-300 hover:-translate-y-1 hover:shadow-card">
      <Link
        href={`/products/${product.slug}`}
        aria-label={`View ${product.name}`}
        className="relative block aspect-square overflow-hidden bg-[#f6f6f4] p-4"
      >
        <SafeImage
          src={product.image}
          alt={product.imageAlt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </Link>

      <div className="flex flex-1 flex-col gap-1.5 px-4 pb-5 pt-3 sm:px-5">
        {discount || product.tags.includes("bestseller") || !product.inStock ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {discount ? (
              <span className="rounded-full bg-berry px-2 py-0.5 text-[11px] font-bold text-white">
                {discount}% off
              </span>
            ) : null}
            {product.tags.includes("bestseller") ? (
              <span className="rounded-full bg-lime px-2 py-0.5 text-[11px] font-bold text-ink">
                Bestseller
              </span>
            ) : null}
            {!product.inStock ? (
              <span className="rounded-full bg-ink/85 px-2 py-0.5 text-[11px] font-bold text-white">
                Out of stock
              </span>
            ) : null}
          </div>
        ) : null}
        <p className="truncate text-[11px] font-bold uppercase tracking-[0.08em] text-moss">
          {product.brand}
        </p>
        <Link
          href={`/products/${product.slug}`}
          className="line-clamp-2 text-sm font-semibold leading-snug tracking-[-0.01em] text-ink transition-colors hover:text-moss focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2"
        >
          {product.name}
        </Link>
        <RatingStars rating={product.rating} reviewCount={product.reviewCount} />

        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-xl font-extrabold tracking-[-0.03em] text-ink">
            {formatMinor(product.priceMinor, product.currency)}
          </span>
          {product.compareAtPriceMinor ? (
            <span className="text-xs text-muted line-through">
              {formatMinor(product.compareAtPriceMinor, product.currency)}
            </span>
          ) : null}
          {discount ? (
            <span className="text-xs font-bold text-berry">-{discount}%</span>
          ) : null}
        </div>

        <p className="text-xs leading-5 text-muted">
          <span className="font-semibold text-ink">FREE delivery</span> over ₹999
        </p>
        {!product.purchasable ? (
          <p className="text-[11px] leading-4 text-muted/80">
            Not available for purchase
          </p>
        ) : null}

        <div className="mt-auto pt-2.5">
          <QuickAddButton
            variantId={product.defaultVariantId}
            purchasable={product.purchasable}
            inStock={product.inStock}
            slug={product.slug}
            variantCount={product.variantCount}
          />
        </div>
      </div>
    </article>
  );
}
