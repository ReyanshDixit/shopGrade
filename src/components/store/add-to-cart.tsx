"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus, ShieldCheck, ShoppingBag, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { CartDto } from "@/lib/services/cart-service";
import type { ProductVariantDto } from "@/lib/services/product-service";

export function AddToCart({
  variants,
  currency,
  canPurchase,
}: {
  variants: ProductVariantDto[];
  currency: string;
  canPurchase: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const initial = useMemo(
    () => variants.find((variant) => variant.inStock) ?? variants[0],
    [variants],
  );
  const [selectedId, setSelectedId] = useState(initial?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const selected = variants.find((variant) => variant.id === selectedId) ?? initial;

  const mutation = useMutation({
    mutationFn: async (_mode: "add" | "buy") => {
      if (!selected) throw new Error("Please choose a variant");
      return apiFetch<{ cart: CartDto }>("/api/cart/items", {
        method: "POST",
        json: { variantId: selected.id, quantity },
      });
    },
    onSuccess: (data, mode) => {
      queryClient.setQueryData(["cart"], data.cart);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      if (mode === "buy") {
        router.push("/cart");
      } else {
        toast.success(`Added ${quantity} × ${selected?.name ?? "item"} to cart`);
      }
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not add item to cart");
    },
  });

  if (!selected) return null;

  const maxQuantity = Math.min(10, Math.max(1, selected.available));
  const compareMinor = selected.compareAtPriceMinor;
  const discount =
    compareMinor && compareMinor > selected.priceMinor
      ? Math.round(((compareMinor - selected.priceMinor) / compareMinor) * 100)
      : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="font-display text-4xl font-extrabold tracking-[-0.035em] text-ink">
          {formatMinor(selected.priceMinor, currency)}
        </span>
        {compareMinor ? (
          <span className="text-lg text-muted line-through">
            {formatMinor(compareMinor, currency)}
          </span>
        ) : null}
        {discount ? (
          <span className="rounded-full bg-lime px-3 py-1 text-xs font-bold text-ink">
            Save {discount}%
          </span>
        ) : null}
        <span className="w-full text-xs text-muted">
          {canPurchase
            ? "Tax and shipping estimates are calculated at checkout."
            : "Not available for purchase until supplier data is verified."}
        </span>
      </div>

      {variants.length > 1 ? (
        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-1 text-sm font-semibold text-ink">Choose an option</legend>
          <div className="flex flex-wrap gap-2">
            {variants.map((variant) => {
              const isSelected = variant.id === selected.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  disabled={!canPurchase || !variant.inStock}
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedId(variant.id);
                    setQuantity(1);
                  }}
                  className={cn(
                    "rounded-full px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 focus-visible:ring-offset-cream disabled:cursor-not-allowed disabled:bg-sand disabled:text-muted/60",
                    isSelected
                      ? "bg-forest text-white"
                      : "bg-white text-ink hover:bg-sand",
                  )}
                >
                  {variant.name}
                  {!variant.inStock ? " · Sold out" : ""}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold text-ink">Quantity</span>
        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-1 rounded-full bg-white p-1 shadow-[inset_0_0_0_1px_var(--color-line)]">
            <button
              type="button"
              aria-label="Decrease quantity"
              disabled={!canPurchase || quantity <= 1}
              onClick={() => setQuantity((value) => Math.max(1, value - 1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink transition-colors hover:bg-sand disabled:opacity-40"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span aria-live="polite" className="w-8 text-center text-sm font-bold">
              {quantity}
            </span>
            <button
              type="button"
              aria-label="Increase quantity"
              disabled={!canPurchase || quantity >= maxQuantity}
              onClick={() => setQuantity((value) => Math.min(maxQuantity, value + 1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink transition-colors hover:bg-sand disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {canPurchase && selected.available > 0 && selected.available <= 5 ? (
            <span className="text-xs font-semibold text-clay">
              Only {selected.available} left in stock
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          size="lg"
          className="flex-1"
          disabled={!canPurchase || !selected.inStock || mutation.isPending}
          onClick={() => mutation.mutate("add")}
        >
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          {!canPurchase
            ? "Not for sale"
            : mutation.isPending && mutation.variables === "add"
            ? "Adding..."
            : selected.inStock
              ? "Add to cart"
              : "Currently unavailable"}
        </Button>
        <Button
          size="lg"
          variant="accent"
          className="flex-1"
          disabled={!canPurchase || !selected.inStock || mutation.isPending}
          onClick={() => mutation.mutate("buy")}
        >
          {canPurchase ? "Buy now" : "Not for sale"}
        </Button>
      </div>

      <div className="grid gap-3 rounded-[24px] bg-white p-5 text-sm text-ink/85 sm:grid-cols-2">
        <div className="flex items-start gap-3">
          <Truck className="mt-0.5 h-5 w-5 shrink-0 text-moss" aria-hidden="true" />
          <div>
            <p className="font-semibold text-ink">Shipping estimate</p>
            <p className="text-xs text-muted">Current checkout uses a fixed fee rule.</p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-moss" aria-hidden="true" />
          <div>
            <p className="font-semibold text-ink">Payment provider</p>
            <p className="text-xs text-muted">Stripe-hosted checkout when configured.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
