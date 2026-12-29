import Link from "next/link";
import { Star } from "lucide-react";
import { formatMinor } from "@/lib/money";
import type { ProductCardDto } from "@/lib/services/product-service";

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
    <article className="group">
      <Link
        href={`/products/${product.slug}`}
        className="block rounded-[26px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
      >
        <div className="relative aspect-square overflow-hidden rounded-[26px] bg-sand">
          {product.image ? (
            <img
              src={product.image}
              alt={product.imageAlt}
              loading={priority ? "eager" : "lazy"}
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center font-display text-4xl font-bold text-muted/40">
              {product.brand.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
            {product.catalogSource === "DEMO" ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">
                Simulation
              </span>
            ) : product.catalogSource === "UNVERIFIED" ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">
                Unverified
              </span>
            ) : (
              <span className="rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-forest">
                Supplier data
              </span>
            )}
            {discount ? (
              <span className="rounded-full bg-lime px-2.5 py-1 text-[11px] font-bold text-ink">
                {discount}% off
              </span>
            ) : null}
            {product.tags.includes("bestseller") ? (
              <span className="rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-forest">
                Bestseller
              </span>
            ) : null}
          </div>
          {!product.inStock ? (
            <div className="absolute inset-0 flex items-end p-3">
              <span className="rounded-full bg-ink/80 px-3 py-1 text-xs font-semibold text-white">
                Out of stock
              </span>
            </div>
          ) : null}
        </div>
        <div className="mt-3.5 flex flex-col gap-1 px-1">
          <p className="text-xs font-medium text-muted">
            {product.brand} · {product.categoryName}
          </p>
          <h3 className="line-clamp-2 font-display text-[15px] font-semibold leading-snug tracking-[-0.015em] text-ink">
            {product.name}
          </h3>
          {product.reviewCount > 0 ? (
            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
              <Star className="h-3.5 w-3.5 fill-[#e7a93b] text-[#e7a93b]" aria-hidden="true" />
              <span className="font-semibold text-ink">{Number(product.rating).toFixed(1)}</span>
              <span>({product.reviewCount} ratings)</span>
            </div>
          ) : null}
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-lg font-bold tracking-[-0.02em] text-ink">
              {formatMinor(product.priceMinor, product.currency)}
            </span>
            {product.compareAtPriceMinor ? (
              <span className="text-sm text-muted line-through">
                {formatMinor(product.compareAtPriceMinor, product.currency)}
              </span>
            ) : null}
          </div>
        </div>
      </Link>
    </article>
  );
}
