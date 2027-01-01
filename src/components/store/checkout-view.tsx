"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Banknote,
  CreditCard,
  LockKeyhole,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonStyles } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { SafeImage } from "@/components/store/safe-image";
import {
  PaymentMethodSelector,
  type PaymentMethodValue,
} from "@/components/store/checkout-payment-methods";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";
import type { CartDto } from "@/lib/services/cart-service";

interface CheckoutResponse {
  orderId: string;
  orderNumber: string;
  checkoutUrl: string;
  totalMinor: number;
  currency: string;
  paymentMethod: PaymentMethodValue;
  requiresPayment: boolean;
  message?: string;
}

interface MeResponse {
  user: { id: string; name: string; email: string; role: string };
}

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `chk_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function paymentNote(method: PaymentMethodValue): string {
  if (method === "demo") return "No real payment or shipment will be made. Your demo order and payment receipt will be saved to ShopGrade.";
  if (method === "cod") {
    return "No payment is needed now. Pay in cash when your order arrives, and we will confirm and reserve your items immediately.";
  }
  if (method === "upi") {
    return "After you continue, you will be redirected to a Razorpay payment link to pay via UPI. ShopGrade never sees your UPI credentials.";
  }
  return "After you continue, you will be redirected to Stripe's secure hosted checkout to complete payment . ShopGrade never stores your card details.";
}

export function CheckoutView({
  userEmail: initialUserEmail,
  demoMode = true,
}: { userEmail?: string | null; demoMode?: boolean } = {}) {
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodValue>(demoMode ? "demo" : "card");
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

  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return (await apiFetch<MeResponse>("/api/auth/me")).user;
      } catch {
        return null;
      }
    },
    enabled: initialUserEmail === undefined,
    staleTime: 60_000,
    retry: false,
  });
  const userEmail =
    initialUserEmail === undefined ? (meQuery.data?.email ?? null) : initialUserEmail;
  const isGuest = !userEmail;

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
          paymentMethod,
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
    return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((current) => ({ ...current, [field]: event.target.value }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (mutation.isPending) return;
    if (isGuest && !form.email.trim()) {
      toast.error("Enter your email address to continue as a guest");
      return;
    }
    mutation.mutate();
  }

  const cart = cartQuery.data;
  const hasUnverifiedItems = cart?.items.some((item) => !item.purchasable) ?? false;
  const unavailableMessage =
    mutation.error?.status === 503
      ? mutation.error.message
      : null;

  const submitLabel = paymentMethod === "demo"
    ? mutation.isPending ? "Placing your demo order..." : "Place order (demo payment)"
    : mutation.isPending
    ? paymentMethod === "cod"
      ? "Placing your order..."
      : paymentMethod === "upi"
        ? "Reserving stock & opening UPI..."
        : "Reserving stock & redirecting..."
    : paymentMethod === "cod"
      ? "Place order (Cash on Delivery)"
      : paymentMethod === "upi"
        ? "Continue to UPI payment"
        : "Continue to secure payment";

  if (cartQuery.isLoading) {
    return (
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="h-96 animate-pulse rounded-2xl border border-[#e6e1d6] bg-white" />
        <div className="h-80 animate-pulse rounded-2xl border border-[#e6e1d6] bg-white" />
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

  if (cart && cart.items.length === 0) {
    return (
      <div className="rounded-2xl border border-[#e6e1d6] bg-white p-10 text-center">
        <h2 className="font-display text-2xl font-bold tracking-[-0.03em]">
          Nothing to check out
        </h2>
        <p className="mt-2 text-sm text-muted">Your bag is empty right now.</p>
        <Link href="/products" className={buttonStyles({ className: "mt-6 rounded-xl" })}>
          Browse products
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
      <div className="flex flex-col gap-5">
        <Link
          href="/cart"
          className="inline-flex items-center gap-2 self-start text-sm font-semibold text-moss hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to bag
        </Link>
        <section className="rounded-2xl border border-[#e6e1d6] bg-white p-5 sm:p-7">
          <h2 className="font-display text-xl font-bold tracking-[-0.03em]">
            Delivery details
          </h2>
          <p className="mt-1 text-sm text-muted">
            We use these details for this order only. All fields are required unless
            marked optional.
          </p>
          {isGuest ? (
            <p className="mt-4 rounded-xl bg-cream px-3.5 py-2.5 text-xs leading-5 text-muted">
              Checking out as a guest.{" "}
              <Link
                href="/login?next=%2Fcheckout"
                className="font-semibold text-moss hover:underline"
              >
                Sign in
              </Link>{" "}
              to use your saved details and track orders in your account.
            </p>
          ) : null}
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
              label={isGuest ? "Email (required)" : "Email for receipt (optional)"}
              type="email"
              autoComplete="email"
              required={isGuest}
              placeholder={
                isGuest ? "you@example.com" : "Defaults to your account email"
              }
              hint={
                isGuest
                  ? "Required. We use this for your order confirmation and receipt."
                  : undefined
              }
              value={form.email}
              onChange={update("email")}
            />
            <div className="sm:col-span-2">
              <Textarea
                label="Order notes (optional)"
                maxLength={500}
                rows={3}
                placeholder="Delivery instructions, landmark, etc."
                value={form.notes}
                onChange={update("notes")}
              />
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-[#e6e1d6] bg-white p-5 sm:p-7">
          <PaymentMethodSelector value={paymentMethod} onChange={setPaymentMethod} disabled={mutation.isPending} demoMode={demoMode} />
          <div className="mt-6 flex items-start gap-3 rounded-xl bg-cream p-4 text-xs leading-5 text-muted">
            {paymentMethod === "cod" ? (
              <Banknote className="mt-0.5 h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
            ) : paymentMethod === "upi" ? (
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
            ) : (
              <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
            )}
            <p>{paymentNote(paymentMethod)}</p>
          </div>
          <div className="mt-4 flex items-start gap-3 rounded-xl bg-cream p-4 text-xs leading-5 text-muted">
            <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
            <p>
              {demoMode
                ? "No card details, UPI credentials or cash payment are required."
                : "Card and UPI payments use Stripe or Razorpay. Cash on Delivery is confirmed without an online payment."}
            </p>
          </div>
        </section>
      </div>

      <aside className="rounded-2xl border border-[#e6e1d6] bg-white p-6 lg:sticky lg:top-24">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold tracking-[-0.03em]">
            Order summary
          </h2>
          <Link href="/cart" className="text-xs font-semibold text-moss hover:underline">
            Edit bag
          </Link>
        </div>
        {cart ? (
          <>
            <ul className="mt-4 flex max-h-72 flex-col gap-3 overflow-auto pr-1">
              {cart.items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 text-sm">
                  <span className="relative block h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[#efeae0] bg-white p-1">
                    <SafeImage
                      src={item.image}
                      alt={item.imageAlt}
                      className="h-full w-full object-contain"
                    />
                    <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-forest px-1 text-[10px] font-bold text-lime">
                      {item.quantity}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-xs font-semibold leading-snug text-ink">
                      {item.name}
                    </span>
                    {item.variantName !== "Default" ? (
                      <span className="block text-[11px] text-muted">{item.variantName}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-ink">
                    {formatMinor(item.lineTotalMinor, cart.currency)}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="mt-5 space-y-2.5 border-t border-[#efeae0] pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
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
              <div className="flex items-baseline justify-between border-t border-[#efeae0] pt-3">
                <dt className="font-bold">Total</dt>
                <dd className="font-display text-2xl font-extrabold tracking-[-0.03em]">
                  {formatMinor(cart.totalMinor, cart.currency)}
                </dd>
              </div>
            </dl>
            {demoMode ? (
              <p className="mt-4 rounded-xl bg-cream px-3.5 py-2.5 text-[11px] leading-4 text-muted">
                No charge will be made for this demo order.
              </p>
            ) : null}
          </>
        ) : (
          <div className="mt-4 h-40 animate-pulse rounded-xl bg-cream" />
        )}
        {hasUnverifiedItems ? (
          <p
            className="mt-4 rounded-xl bg-[#fbecef] p-3 text-xs font-medium text-berry"
            role="status"
          >
            Some items are no longer available. Remove them from your bag to continue.
          </p>
        ) : null}
        {mutation.isError && mutation.error ? (
          <p
            className="mt-4 rounded-xl bg-[#fbecef] p-3 text-xs font-medium text-berry"
            role="alert"
          >
            {unavailableMessage ??
              ((mutation.error as Error).message || "Checkout could not be started.")}
          </p>
        ) : null}
        <Button
          type="submit"
          size="lg"
          className="mt-5 w-full rounded-[28px]"
          disabled={mutation.isPending || !cart || cart.items.length === 0 || hasUnverifiedItems}
        >
          {submitLabel}
        </Button>
        <p className="mt-3 text-center text-xs leading-5 text-muted">
          By placing your order you agree to our{" "}
          <Link href="/policies/terms" className="font-semibold text-moss hover:underline">
            terms
          </Link>
          ,{" "}
          <Link href="/policies/refund" className="font-semibold text-moss hover:underline">
            refund policy
          </Link>
          ,{" "}
          <Link href="/policies/shipping" className="font-semibold text-moss hover:underline">
            shipping policy
          </Link>{" "}
          and{" "}
          <Link href="/policies/payments" className="font-semibold text-moss hover:underline">
            payments policy
          </Link>
          .
        </p>
      </aside>
    </form>
  );
}
