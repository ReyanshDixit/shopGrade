"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  Truck,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonStyles } from "@/components/ui/button";
import { SafeImage } from "@/components/store/safe-image";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";
import type { CartDto, CartItemDto } from "@/lib/services/cart-service";

interface MeResponse {
  user: { id: string; name: string; email: string; role: string };
}

const REMOVED_UNDO_MS = 6000;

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
    onError: (error: Error) => {
      toast.error(error.message);
      void cartQuery.refetch();
    },
  });

  const restoreMutation = useMutation({
    mutationFn: async (item: { variantId: string; quantity: number }) =>
      apiFetch<{ cart: CartDto }>("/api/cart/items", {
        method: "POST",
        json: item,
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(["cart"], data.cart);
      toast.success("Restored to your bag");
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not restore this item");
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (item: CartItemDto) =>
      apiFetch<{ cart: CartDto }>(`/api/cart/items/${item.id}`, { method: "DELETE" }),
    onSuccess: (data, item) => {
      queryClient.setQueryData(["cart"], data.cart);
      toast.success("Removed from bag", {
        duration: REMOVED_UNDO_MS,
        action: {
          label: "Undo",
          onClick: () =>
            restoreMutation.mutate({ variantId: item.variantId, quantity: item.quantity }),
        },
      });
    },
    onError: (error: Error) => {
      toast.error(error.message);
      void cartQuery.refetch();
    },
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
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="h-72 animate-pulse rounded-2xl border border-[#e6e1d6] bg-white" />
        <div className="h-72 animate-pulse rounded-2xl border border-[#e6e1d6] bg-white" />
      </div>
    );
  }

  if (cartQuery.isError) {
    return (
      <div className="rounded-2xl border border-[#e6e1d6] bg-white p-8 text-center">
        <p className="font-display text-lg font-bold">We could not load your bag.</p>
        <p className="mt-2 text-sm text-muted">Check your connection and try again.</p>
        <Button className="mt-5 rounded-xl" onClick={() => void cartQuery.refetch()}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try again
        </Button>
      </div>
    );
  }

  const cart = cartQuery.data;
  if (!cart || cart.items.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-2xl border border-[#e6e1d6] bg-white px-6 py-16 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-cream text-moss">
          <ShoppingBag className="h-7 w-7" aria-hidden="true" />
        </span>
        <h2 className="mt-5 font-display text-2xl font-bold tracking-[-0.03em]">
          Your bag is empty
        </h2>
        <p className="mt-2 max-w-sm text-sm text-muted">
          Browse the catalog and add something you like — it will show up here with
          live quantities and totals.
        </p>
        <Link
          href="/products"
          className={buttonStyles({ variant: "primary", className: "mt-6 rounded-xl" })}
        >
          Start shopping
        </Link>
      </div>
    );
  }

  const busy = updateMutation.isPending || removeMutation.isPending;
  const updatingItemId = updateMutation.isPending ? updateMutation.variables?.itemId : null;
  const removingItemId = removeMutation.isPending ? removeMutation.variables?.id : null;
  const canCheckout = cart.items.every((item) => item.purchasable);
  const hasDemoItems = cart.items.some((item) => item.catalogSource === "DEMO");
  const hasUnverifiedItems = cart.items.some((item) => !item.purchasable);
  const freeShippingUnlocked = cart.freeShippingRemainingMinor === 0;
  const progress = Math.min(
    100,
    Math.round((cart.subtotalMinor / cart.freeShippingThresholdMinor) * 100),
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
      <div className="flex flex-col gap-4">
        {cancelled ? (
          <div
            className="rounded-xl bg-[#fbefd2] px-4 py-3.5 text-sm font-medium text-[#6d4a0d]"
            role="status"
          >
            Payment was cancelled. Your bag is still here — ready when you are.
          </div>
        ) : null}
        {hasDemoItems ? (
          <p className="rounded-xl bg-cream px-4 py-3 text-xs leading-5 text-muted">
            <span className="font-semibold text-ink">Demo catalog:</span> item names,
            brands and images come from a public dataset; prices, discounts and
            stock are simulated in INR.
          </p>
        ) : null}
        <div className="overflow-hidden rounded-2xl border border-[#e6e1d6] bg-white px-4 sm:px-6">
          <ul className="flex flex-col divide-y divide-[#efeae0]">
            {cart.items.map((item) => (
              <CartLine
                key={item.id}
                item={item}
                currency={cart.currency}
                busy={busy}
                updating={updatingItemId === item.id}
                removing={removingItemId === item.id}
                onQuantity={(quantity) =>
                  updateMutation.mutate({ itemId: item.id, quantity })
                }
                onRemove={() => removeMutation.mutate(item)}
              />
            ))}
          </ul>
        </div>
        <Link
          href="/products"
          className="self-start text-sm font-semibold text-moss hover:underline"
        >
          ← Continue shopping
        </Link>
      </div>

      <aside className="rounded-2xl border border-[#e6e1d6] bg-white p-6 lg:sticky lg:top-24">
        <h2 className="font-display text-xl font-bold tracking-[-0.03em]">Order summary</h2>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">
              Subtotal ({cart.itemCount} item{cart.itemCount === 1 ? "" : "s"})
            </dt>
            <dd className="font-semibold">{formatMinor(cart.subtotalMinor, cart.currency)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Delivery</dt>
            <dd className="font-semibold">
              {cart.shippingMinor === 0 ? "Free" : formatMinor(cart.shippingMinor, cart.currency)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Estimated tax (18%)</dt>
            <dd className="font-semibold">{formatMinor(cart.taxMinor, cart.currency)}</dd>
          </div>
          <div className="flex items-baseline justify-between border-t border-[#efeae0] pt-3">
            <dt className="font-bold">Total</dt>
            <dd className="font-display text-2xl font-extrabold tracking-[-0.03em]">
              {formatMinor(cart.totalMinor, cart.currency)}
            </dd>
          </div>
        </dl>

        <div className="mt-5 rounded-xl bg-cream p-4">
          {freeShippingUnlocked ? (
            <p className="flex items-center gap-2 text-xs font-semibold text-forest">
              <Check className="h-4 w-4 text-moss" aria-hidden="true" />
              Free delivery unlocked on this order
            </p>
          ) : (
            <>
              <p className="flex items-center gap-2 text-xs font-medium text-ink">
                <Truck className="h-4 w-4 text-moss" aria-hidden="true" />
                Add{" "}
                <strong>
                  {formatMinor(cart.freeShippingRemainingMinor, cart.currency)}
                </strong>{" "}
                more for free delivery
              </p>
              <div
                className="mt-2.5 h-2 overflow-hidden rounded-full bg-sand"
                role="progressbar"
                aria-label="Progress toward free delivery"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
              >
                <div className="h-full rounded-full bg-moss" style={{ width: `${progress}%` }} />
              </div>
              <p className="mt-2 text-[11px] text-muted">
                Flat ₹79 delivery on orders below ₹999.
              </p>
            </>
          )}
        </div>

        {hasUnverifiedItems ? (
          <p
            className="mt-4 rounded-xl bg-[#fbecef] p-3 text-xs font-medium text-berry"
            role="status"
          >
            Some items are no longer available. Remove them from your bag to continue.
          </p>
        ) : null}

        <Button
          className="mt-5 w-full rounded-xl"
          size="lg"
          onClick={goToCheckout}
          disabled={busy || !canCheckout}
        >
          {meQuery.data ? "Proceed to checkout" : "Sign in to checkout"}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
        <p className="mt-3 text-center text-xs leading-5 text-muted">
          Prices and stock are re-verified on the server at checkout. Demo orders use
          Stripe test mode.
        </p>
      </aside>
    </div>
  );
}

function CartLine({
  item,
  currency,
  busy,
  updating,
  removing,
  onQuantity,
  onRemove,
}: {
  item: CartItemDto;
  currency: string;
  busy: boolean;
  updating: boolean;
  removing: boolean;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
}) {
  const atMax = item.quantity >= item.maxQuantity;
  return (
    <li className={`flex gap-4 py-5 transition-opacity first:pt-5 last:pb-5 ${removing ? "opacity-50" : ""}`}>
      <Link
        href={`/products/${item.slug}`}
        className="block h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-[#efeae0] bg-white p-2 sm:h-28 sm:w-28"
        aria-label={`View ${item.name}`}
      >
        <SafeImage
          src={item.image}
          alt={item.imageAlt}
          className="h-full w-full object-contain"
        />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href={`/products/${item.slug}`}
              className="line-clamp-2 text-sm font-semibold leading-snug tracking-[-0.01em] text-ink hover:text-moss sm:text-base"
            >
              {item.name}
            </Link>
            <p className="mt-1 text-xs text-muted">
              {item.variantName !== "Default" ? `${item.variantName} · ` : ""}
              {formatMinor(item.unitPriceMinor, currency)} each
            </p>
            {item.compareAtPriceMinor ? (
              <p className="text-[11px] text-muted">
                <span className="line-through">
                  {formatMinor(item.compareAtPriceMinor, currency)}
                </span>{" "}
                <span className="font-semibold text-berry">deal price</span>
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            aria-label={`Remove ${item.name} from bag`}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-[#fbecef] hover:text-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest disabled:opacity-40"
          >
            {removing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {!item.purchasable ? (
          <p className="text-xs font-semibold text-berry">
            No longer available — remove it to continue.
          </p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-end justify-between gap-3 pt-2">
          <div className="flex flex-col gap-1">
            <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-[#e6e1d6] bg-white p-1">
              <button
                type="button"
                aria-label={`Decrease quantity of ${item.name}`}
                disabled={busy || item.quantity <= 1}
                onClick={() => onQuantity(item.quantity - 1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink transition-colors hover:bg-cream disabled:opacity-40"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span className="w-7 text-center text-sm font-bold" aria-live="polite">
                {updating ? (
                  <Loader2 className="mx-auto h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  item.quantity
                )}
              </span>
              <button
                type="button"
                aria-label={`Increase quantity of ${item.name}`}
                disabled={busy || atMax}
                onClick={() => onQuantity(item.quantity + 1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink transition-colors hover:bg-cream disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            {atMax && item.maxQuantity < 10 ? (
              <span className="text-[11px] font-medium text-clay">
                Only {item.maxQuantity} available
              </span>
            ) : null}
          </div>
          <span className="text-lg font-extrabold tracking-[-0.02em] text-ink">
            {formatMinor(item.lineTotalMinor, currency)}
          </span>
        </div>
      </div>
    </li>
  );
}
