"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonStyles } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";
import type { CartDto, CartItemDto } from "@/lib/services/cart-service";

interface MeResponse {
  user: { id: string; name: string; email: string; role: string };
}

export function CartView({ cancelled = false }: { cancelled?: boolean }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const cartQuery = useQuery<CartDto>({
    queryKey: ["cart"],
    queryFn: async () => (await apiFetch<{ cart: CartDto }>("/api/cart")).cart,
  });

  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return (await apiFetch<MeResponse>("/api/auth/me")).user;
      } catch {
        return null;
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ itemId, quantity }: { itemId: string; quantity: number }) =>
      apiFetch<{ cart: CartDto }>(`/api/cart/items/${itemId}`, {
        method: "PATCH",
        json: { quantity },
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(["cart"], data.cart);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeMutation = useMutation({
    mutationFn: async (itemId: string) =>
      apiFetch<{ cart: CartDto }>(`/api/cart/items/${itemId}`, { method: "DELETE" }),
    onSuccess: (data) => {
      queryClient.setQueryData(["cart"], data.cart);
      toast.success("Item removed");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function goToCheckout() {
    if (!meQuery.data) {
      router.push("/login?next=%2Fcheckout");
      return;
    }
    router.push("/checkout");
  }

  if (cartQuery.isLoading) {
    return (
      <div className="grid gap-8 lg:grid-cols-[1.6fr_1fr]">
        <div className="h-72 animate-pulse rounded-[28px] bg-white" />
        <div className="h-72 animate-pulse rounded-[28px] bg-white" />
      </div>
    );
  }

  if (cartQuery.isError) {
    return (
      <div className="rounded-[28px] bg-white p-8 text-center">
        <p className="font-display text-lg font-bold">We could not load your cart.</p>
        <p className="mt-2 text-sm text-muted">Please refresh the page and try again.</p>
      </div>
    );
  }

  const cart = cartQuery.data;
  if (!cart || cart.items.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-[32px] bg-white px-6 py-16 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-sand text-moss">
          <ShoppingBag className="h-7 w-7" aria-hidden="true" />
        </span>
        <h2 className="mt-5 font-display text-2xl font-bold tracking-[-0.03em]">
          Your cart is empty
        </h2>
        <p className="mt-2 max-w-sm text-sm text-muted">
          Add a few everyday essentials and they will show up here.
        </p>
        <Link href="/products" className={buttonStyles({ variant: "primary", className: "mt-6" })}>
          Start shopping
        </Link>
      </div>
    );
  }

  const busy = updateMutation.isPending || removeMutation.isPending;
  const canCheckout = cart.items.every((item) => item.purchasable);

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[1.6fr_1fr]">
      <div className="flex flex-col gap-4">
        {cancelled ? (
          <div className="rounded-[24px] bg-[#fbefd2] px-5 py-4 text-sm font-medium text-[#6d4a0d]" role="status">
            Payment was cancelled. Your cart is still here — ready when you are.
          </div>
        ) : null}
        <div className="rounded-[28px] bg-white p-4 sm:p-6">
          <ul className="flex flex-col divide-y divide-line">
            {cart.items.map((item) => (
              <CartLine
                key={item.id}
                item={item}
                currency={cart.currency}
                busy={busy}
                onQuantity={(quantity) =>
                  updateMutation.mutate({ itemId: item.id, quantity })
                }
                onRemove={() => removeMutation.mutate(item.id)}
              />
            ))}
          </ul>
        </div>
        <Link href="/products" className="self-start text-sm font-semibold text-moss hover:underline">
          ← Continue shopping
        </Link>
      </div>

      <aside className="rounded-[32px] bg-white p-6 shadow-card lg:sticky lg:top-28">
        <h2 className="font-display text-xl font-bold tracking-[-0.03em]">Order summary</h2>
        <dl className="mt-5 space-y-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Subtotal ({cart.itemCount} items)</dt>
            <dd className="font-semibold">{formatMinor(cart.subtotalMinor, cart.currency)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Delivery</dt>
            <dd className="font-semibold">
              {cart.shippingMinor === 0
                ? "Free"
                : formatMinor(cart.shippingMinor, cart.currency)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Estimated tax (18%)</dt>
            <dd className="font-semibold">{formatMinor(cart.taxMinor, cart.currency)}</dd>
          </div>
          <div className="flex justify-between border-t border-line pt-3 text-base">
            <dt className="font-bold">Total</dt>
            <dd className="font-display text-xl font-extrabold tracking-[-0.02em]">
              {formatMinor(cart.totalMinor, cart.currency)}
            </dd>
          </div>
        </dl>

        {cart.freeShippingRemainingMinor > 0 ? (
          <div className="mt-5 rounded-[20px] bg-cream p-4">
            <p className="text-xs font-medium text-ink">
              Add{" "}
              <strong>{formatMinor(cart.freeShippingRemainingMinor, cart.currency)}</strong>{" "}
              more for free delivery.
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-sand" aria-hidden="true">
              <div
                className="h-full rounded-full bg-moss"
                style={{
                  width: `${Math.min(100, Math.round((cart.subtotalMinor / cart.freeShippingThresholdMinor) * 100))}%`,
                }}
              />
            </div>
          </div>
        ) : null}

        {!canCheckout ? (
          <p className="mt-5 rounded-xl bg-amber-50 p-3 text-xs font-medium text-amber-900" role="status">
            Simulation and unverified listings cannot be purchased. Remove them to continue.
          </p>
        ) : null}
        <Button
          className="mt-6 w-full"
          size="lg"
          onClick={goToCheckout}
          disabled={busy || !canCheckout}
        >
          {meQuery.data ? "Proceed to checkout" : "Sign in to checkout"}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
        <p className="mt-3 text-center text-xs text-muted">
          Prices and stock are re-verified on the server at checkout.
        </p>
      </aside>
    </div>
  );
}

function CartLine({
  item,
  currency,
  busy,
  onQuantity,
  onRemove,
}: {
  item: CartItemDto;
  currency: string;
  busy: boolean;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex gap-4 py-5 first:pt-0 last:pb-0">
      <Link
        href={`/products/${item.slug}`}
        className="h-24 w-24 shrink-0 overflow-hidden rounded-[20px] bg-sand sm:h-28 sm:w-28"
      >
        {item.image ? (
          <img
            src={item.image}
            alt={item.imageAlt}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-xs font-semibold text-muted">
            {item.name.slice(0, 2).toUpperCase()}
          </span>
        )}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href={`/products/${item.slug}`}
              className="line-clamp-2 font-display text-base font-semibold tracking-[-0.02em] hover:text-moss"
            >
              {item.name}
            </Link>
            <p className="mt-0.5 text-xs text-muted">
              {item.variantName !== "Default" ? `${item.variantName} · ` : ""}
              {formatMinor(item.unitPriceMinor, currency)} each
            </p>
            <p className="text-[11px] font-semibold text-muted">
              {item.catalogSource === "DEMO"
                ? "Simulation — not supplier data"
                : item.catalogSource === "SUPPLIER"
                  ? "Supplier feed"
                  : "Unverified catalog"}
            </p>
          </div>
          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            aria-label={`Remove ${item.name} from cart`}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-[#f9dfe5] hover:text-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {!item.purchasable ? (
          <p className="text-xs font-semibold text-berry">
            No longer available — remove it to continue.
          </p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="inline-flex items-center gap-1 rounded-full bg-cream p-1">
            <button
              type="button"
              aria-label={`Decrease quantity of ${item.name}`}
              disabled={busy || item.quantity <= 1}
              onClick={() => onQuantity(item.quantity - 1)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink transition-colors hover:bg-sand disabled:opacity-40"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="w-7 text-center text-sm font-bold">{item.quantity}</span>
            <button
              type="button"
              aria-label={`Increase quantity of ${item.name}`}
              disabled={busy || item.quantity >= item.maxQuantity}
              onClick={() => onQuantity(item.quantity + 1)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink transition-colors hover:bg-sand disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <span className="font-display text-lg font-bold tracking-[-0.02em]">
            {formatMinor(item.lineTotalMinor, currency)}
          </span>
        </div>
      </div>
    </li>
  );
}
