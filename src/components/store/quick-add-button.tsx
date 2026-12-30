"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { CartDto } from "@/lib/services/cart-service";

export function QuickAddButton({
  variantId,
  purchasable,
  inStock,
  slug,
  variantCount,
  className,
}: {
  variantId: string | null;
  purchasable: boolean;
  inStock: boolean;
  slug: string;
  variantCount: number;
  className?: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [added, setAdded] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const mutation = useMutation({
    mutationFn: async () => {
      if (!variantId) throw new Error("This product is not available right now");
      return apiFetch<{ cart: CartDto }>("/api/cart/items", {
        method: "POST",
        json: { variantId, quantity: 1 },
      });
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["cart"], data.cart);
      setAdded(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setAdded(false), 1800);
      toast.success("Added to bag", {
        action: {
          label: "View bag",
          onClick: () => router.push("/cart"),
        },
      });
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not add this item to your bag");
    },
  });

  const base =
    "inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold tracking-[-0.01em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed";

  if (!purchasable) {
    return (
      <span
        aria-disabled="true"
        className={cn(base, "cursor-not-allowed bg-[#efede6] text-muted", className)}
      >
        Not available
      </span>
    );
  }

  if (!inStock || !variantId) {
    return (
      <span
        aria-disabled="true"
        className={cn(base, "cursor-not-allowed bg-[#efede6] text-muted", className)}
      >
        Out of stock
      </span>
    );
  }

  if (variantCount > 1) {
    return (
      <Link
        href={`/products/${slug}`}
        className={cn(base, "bg-lime text-ink hover:bg-[#c7e657]", className)}
      >
        Choose options
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => mutation.mutate()}
      disabled={mutation.isPending}
      className={cn(
        base,
        added ? "bg-forest text-white" : "bg-lime text-ink hover:bg-[#c7e657] active:bg-[#b7d64a]",
        className,
      )}
    >
      {mutation.isPending ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : added ? (
        <Check className="h-4 w-4" aria-hidden="true" />
      ) : (
        <ShoppingBag className="h-4 w-4" aria-hidden="true" />
      )}
      {mutation.isPending ? "Adding..." : added ? "Added to bag" : "Add to Bag"}
    </button>
  );
}
