"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Minus, Plus, ShieldCheck, ShoppingBag, Truck } from "lucide-react";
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
  const [justAdded, setJustAdded] = useState(false);
  const selected = variants.find((variant) => variant.id === selectedId) ?? initial;

  const mutation = useMutation({
    mutationFn: async (_mode: "add" | "buy") => {
      if (!selected) throw new Error("Please choose an option");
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
        setJustAdded(true);
        window.setTimeout(() => setJustAdded(false), 1800);
        toast.success(`Added ${quantity} × ${selected?.name ?? "item"} to your bag`, {
          action: { label: "View bag", onClick: () => router.push("/cart") },
        });
      }
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not add item to your bag");
    },
  });

  if (!selected) return null;

  const maxQuantity = Math.min(10, Math.max(1, selected.available));
  const compareMinor = selected.compareAtPriceMinor;
  const discount =
    compareMinor && compareMinor > selected.priceMinor
      ? Math.round(((compareMinor - selected.priceMinor) / compareMinor) * 100)
      : null;
  const disabled = !canPurchase || !selected.inStock || mutation.isPending;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-[#e6e1d6] pb-5">
        <span className="text-4xl font-extrabold tracking-[-0.035em] text-ink">
          {formatMinor(selected.priceMinor, currency)}
        </span>
        {compareMinor ? (
          <span className="text-lg text-muted line-through">
            {formatMinor(compareMinor, currency)}
          </span>
        ) : null}
        {discount ? (
          <span className="rounded-md bg-lime px-2 py-0.5 text-xs font-bold text-ink">
            Save {discount}%
          </span>
        ) : null}
        <span className="w-full text-xs text-muted">
          {canPurchase
            ? "Simulated INR price · inclusive of estimated taxes · delivery calculated in your bag"
            : "This listing is unavailable until its catalog source is verified."}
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
                    "rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-[#efede6] disabled:text-muted/60",
                    isSelected
                      ? "border-forest bg-forest text-white"
                      : "border-[#e6e1d6] bg-white text-ink hover:bg-cream",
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

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-ink">Quantity</span>
          <div className="inline-flex items-center gap-1 rounded-xl border border-[#e6e1d6] bg-white p-1">
            <button
              type="button"
              aria-label="Decrease quantity"
              disabled={!canPurchase || quantity <= 1}
              onClick={() => setQuantity((value) => Math.max(1, value - 1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink transition-colors hover:bg-cream disabled:opacity-40"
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
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink transition-colors hover:bg-cream disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {canPurchase && selected.available > 0 && selected.available <= 5 ? (
          <p className="self-end pb-2 text-xs font-semibold text-clay">
            Only {selected.available} left in stock
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          size="lg"
          className="flex-1 rounded-xl"
          disabled={disabled}
          onClick={() => mutation.mutate("add")}
        >
          {justAdded ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          )}
          {!canPurchase
            ? "Not available"
            : mutation.isPending && mutation.variables === "add"
              ? "Adding..."
              : justAdded
                ? "Added to bag"
                : selected.inStock
                  ? "Add to Bag"
                  : "Out of stock"}
        </Button>
        <Button
          size="lg"
          variant="accent"
          className="flex-1 rounded-xl"
          disabled={disabled}
          onClick={() => mutation.mutate("buy")}
        >
          {canPurchase ? (mutation.isPending && mutation.variables === "buy" ? "Opening bag..." : "Buy Now") : "Not available"}
        </Button>
      </div>

      <div className="grid gap-3 rounded-2xl border border-[#e6e1d6] bg-white p-4 text-sm text-ink/85 sm:grid-cols-2">
        <div className="flex items-start gap-3">
          <Truck className="mt-0.5 h-5 w-5 shrink-0 text-moss" aria-hidden="true" />
          <div>
            <p className="font-semibold text-ink">Free delivery over ₹999</p>
            <p className="text-xs leading-5 text-muted">
              Flat ₹79 delivery below ₹999 in this demo.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-moss" aria-hidden="true" />
          <div>
            <p className="font-semibold text-ink">Secure test checkout</p>
            <p className="text-xs leading-5 text-muted">
              Stripe-hosted payment when configured; stock is reserved when you check out.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
