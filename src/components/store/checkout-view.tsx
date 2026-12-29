"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonStyles } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";
import type { CartDto } from "@/lib/services/cart-service";

interface CheckoutResponse {
  orderId: string;
  orderNumber: string;
  checkoutUrl: string;
  totalMinor: number;
  currency: string;
}

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `chk_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function CheckoutView() {
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [form, setForm] = useState({
    fullName: "",
    phone: "",
    line1: "",
    line2: "",
    city: "",
    state: "",
    postalCode: "",
    email: "",
    notes: "",
  });

  const cartQuery = useQuery<CartDto>({
    queryKey: ["cart"],
    queryFn: async () => (await apiFetch<{ cart: CartDto }>("/api/cart")).cart,
  });

  const mutation = useMutation({
    mutationFn: async () =>
      apiFetch<CheckoutResponse>("/api/checkout", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        json: {
          shippingAddress: {
            fullName: form.fullName,
            phone: form.phone,
            line1: form.line1,
            line2: form.line2,
            city: form.city,
            state: form.state,
            postalCode: form.postalCode,
            country: "IN",
          },
          ...(form.email.trim() ? { email: form.email.trim() } : {}),
          ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
        },
      }),
    onSuccess: (data) => {
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
      }
    },
    onError: (error: Error & { status?: number }) => {
      if (error.status === 401) {
        window.location.assign("/login?next=%2Fcheckout");
        return;
      }
      toast.error(error.message || "Checkout could not be started");
    },
  });

  function update(field: keyof typeof form) {
    return (event: React.ChangeEvent<HTMLInputElement>) =>
      setForm((current) => ({ ...current, [field]: event.target.value }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (mutation.isPending) return;
    mutation.mutate();
  }

  const cart = cartQuery.data;
  const hasUnverifiedItems = cart?.items.some((item) => !item.purchasable) ?? false;
  if (cart && cart.items.length === 0) {
    return (
      <div className="rounded-[32px] bg-white p-10 text-center">
        <h2 className="font-display text-2xl font-bold tracking-[-0.03em]">Nothing to check out</h2>
        <p className="mt-2 text-sm text-muted">Your cart is empty right now.</p>
        <Link href="/products" className={buttonStyles({ className: "mt-6" })}>
          Browse products
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid items-start gap-8 lg:grid-cols-[1.6fr_1fr]">
      <div className="flex flex-col gap-6">
        <Link href="/cart" className="inline-flex items-center gap-2 self-start text-sm font-semibold text-moss hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to cart
        </Link>
        <section className="rounded-[32px] bg-white p-6 sm:p-8">
          <h2 className="font-display text-xl font-bold tracking-[-0.03em]">Delivery details</h2>
          <p className="mt-1 text-sm text-muted">
            We will use these details for this order only. All fields are required unless marked optional.
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Input
              label="Full name"
              autoComplete="name"
              required
              minLength={2}
              maxLength={120}
              value={form.fullName}
              onChange={update("fullName")}
            />
            <Input
              label="Phone"
              type="tel"
              autoComplete="tel"
              required
              placeholder="+91 98765 43210"
              value={form.phone}
              onChange={update("phone")}
            />
            <div className="sm:col-span-2">
              <Input
                label="Address line 1"
                autoComplete="address-line1"
                required
                minLength={4}
                maxLength={200}
                placeholder="Flat, house no., building, street"
                value={form.line1}
                onChange={update("line1")}
              />
            </div>
            <div className="sm:col-span-2">
              <Input
                label="Address line 2 (optional)"
                autoComplete="address-line2"
                maxLength={200}
                value={form.line2}
                onChange={update("line2")}
              />
            </div>
            <Input
              label="City"
              autoComplete="address-level2"
              required
              minLength={2}
              value={form.city}
              onChange={update("city")}
            />
            <Input
              label="State"
              autoComplete="address-level1"
              required
              minLength={2}
              value={form.state}
              onChange={update("state")}
            />
            <Input
              label="PIN code"
              autoComplete="postal-code"
              required
              inputMode="numeric"
              pattern="[A-Za-z0-9][A-Za-z0-9 \-]{2,11}"
              value={form.postalCode}
              onChange={update("postalCode")}
            />
            <Input
              label="Email for receipt (optional)"
              type="email"
              autoComplete="email"
              placeholder="Defaults to your account email"
              value={form.email}
              onChange={update("email")}
            />
            <div className="sm:col-span-2">
              <Input
                label="Order notes (optional)"
                maxLength={500}
                placeholder="Delivery instructions, landmark, etc."
                value={form.notes}
                onChange={update("notes")}
              />
            </div>
          </div>
          <div className="mt-6 flex items-start gap-3 rounded-[20px] bg-cream p-4 text-xs text-muted">
            <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
            <p>
              After you continue, you will be redirected to Stripe&apos;s secure hosted checkout
              to complete payment. shopGrade never stores your card details.
            </p>
          </div>
        </section>
      </div>

      <aside className="rounded-[32px] bg-white p-6 shadow-card lg:sticky lg:top-28">
        <h2 className="font-display text-xl font-bold tracking-[-0.03em]">Your order</h2>
        {cart ? (
          <>
            <ul className="mt-4 flex max-h-72 flex-col gap-3 overflow-auto pr-1">
              {cart.items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 text-sm">
                  <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-sand">
                    {item.image ? (
                      <img src={item.image} alt="" className="h-full w-full object-cover" />
                    ) : null}
                    <span className="absolute -right-0 -top-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-forest px-1 text-[10px] font-bold text-lime">
                      {item.quantity}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{item.name}</span>
                    <span className="block text-xs text-muted">{item.variantName}</span>
                    <span className="block text-[11px] font-semibold text-muted">
                      {item.catalogSource === "DEMO"
                        ? "Simulation"
                        : item.catalogSource === "SUPPLIER"
                          ? "Supplier feed"
                          : "Unverified"}
                    </span>
                  </span>
                  <span className="font-semibold">
                    {formatMinor(item.lineTotalMinor, cart.currency)}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="mt-5 space-y-2.5 border-t border-line pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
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
              <div className="flex justify-between border-t border-line pt-3 text-base">
                <dt className="font-bold">Total</dt>
                <dd className="font-display text-xl font-extrabold tracking-[-0.02em]">
                  {formatMinor(cart.totalMinor, cart.currency)}
                </dd>
              </div>
            </dl>
          </>
        ) : (
          <div className="mt-4 h-40 animate-pulse rounded-2xl bg-cream" />
        )}
        {hasUnverifiedItems ? (
          <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs font-medium text-amber-900" role="status">
            Simulation and unverified listings cannot be purchased. Remove them from your cart to continue.
          </p>
        ) : null}
        <Button
          type="submit"
          size="lg"
          className="mt-6 w-full"
          disabled={
            mutation.isPending ||
            !cart ||
            cart.items.length === 0 ||
            hasUnverifiedItems
          }
        >
          {mutation.isPending ? "Reserving stock & redirecting..." : "Continue to secure payment"}
        </Button>
        <p className="mt-3 text-center text-xs text-muted">
          By continuing you agree to our{" "}
          <Link href="/terms" className="font-semibold text-moss hover:underline">
            terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="font-semibold text-moss hover:underline">
            privacy policy
          </Link>
          .
        </p>
      </aside>
    </form>
  );
}
