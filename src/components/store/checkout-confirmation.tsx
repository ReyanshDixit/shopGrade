"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock3,
  PackageOpen,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { Badge, orderStatusTone } from "@/components/ui/badge";
import { Button, buttonStyles } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";

interface ConfirmationOrder {
  id: string;
  orderNumber: string;
  status: string;
  currency: string;
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  createdAt: string;
  paidAt: string | null;
  itemCount: number;
  items: {
    name: string;
    variantName: string;
    quantity: number;
    unitPriceMinor: number;
    totalMinor: number;
  }[];
  paymentMethod: string | null;
  paymentStatus: string | null;
  demoDeliveryWindow: { etaFrom: string; etaTo: string } | null;
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  stripe: "Card (Stripe)",
  razorpay: "UPI (Razorpay)",
  cod: "Cash on Delivery",
  demo: "Demo payment",
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  REQUIRES_ACTION: "Requires action",
  PROCESSING: "Processing",
  SUCCEEDED: "Paid",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
  SIMULATED: "Simulated (no charge)",
};

function confirmationMessage(order: ConfirmationOrder): string {
  if (order.status === "PAYMENT_PENDING" || order.status === "PENDING") {
    if (order.paymentMethod === "cod") {
      return "We are confirming your Cash on Delivery order. This page refreshes automatically.";
    }
    return "We are waiting for payment confirmation from the payment provider. This page refreshes automatically.";
  }
  if (order.status === "PROCESSING") {
    return order.paymentMethod === "cod"
      ? "Order confirmed. Pay in cash when your order arrives."
      : "Order confirmed and being prepared for dispatch.";
  }
  switch (order.status) {
    case "PAID":
      return "Payment confirmed. We are preparing your order.";
    case "SHIPPED":
      return "Your order is on its way.";
    case "DELIVERED":
      return "Delivered. Thank you for shopping with ShopGrade.";
    case "CANCELLED":
      return "This order was cancelled. Any reserved stock has been released.";
    case "REFUNDED":
      return "This order has been refunded.";
    case "DEMO_PLACED":
      return "Demo order placed. No real payment was collected and no shipment will be created.";
    default:
      return "Your order has been received.";
  }
}

function StatusIcon({ status }: { status: string }) {
  if (status === "CANCELLED") {
    return <XCircle className="h-6 w-6" aria-hidden="true" />;
  }
  if (status === "PAYMENT_PENDING" || status === "PENDING") {
    return <Clock3 className="h-6 w-6" aria-hidden="true" />;
  }
  return <CheckCircle2 className="h-6 w-6" aria-hidden="true" />;
}

export function CheckoutConfirmation({
  accountId,
  orderId,
  accessToken,
}: {
  accountId: string | null;
  orderId: string | null;
  accessToken: string | null;
}) {
  const enabled = Boolean(orderId && orderId.trim());
  const query = useQuery<{ order: ConfirmationOrder }>({
    queryKey: ["order-confirmation", accountId, orderId, accessToken],
    queryFn: () => {
      const params = new URLSearchParams({ orderId: orderId ?? "" });
      if (accessToken) params.set("access", accessToken);
      return apiFetch<{ order: ConfirmationOrder }>(
        `/api/orders/confirmation?${params.toString()}`,
      );
    },
    enabled,
    retry: false,
    refetchInterval: (current) => {
      const status = current.state.data?.order.status;
      return status === "PAYMENT_PENDING" || status === "PENDING" ? 4000 : false;
    },
  });

  const policyLinks = (
    <p className="text-center text-xs leading-5 text-muted">
      Read our{" "}
      <Link href="/policies/refund" className="font-semibold text-moss hover:underline">
        refund policy
      </Link>
      ,{" "}
      <Link href="/policies/shipping" className="font-semibold text-moss hover:underline">
        shipping policy
      </Link>
      ,{" "}
      <Link href="/policies/payments" className="font-semibold text-moss hover:underline">
        payments policy
      </Link>{" "}
      and{" "}
      <Link href="/policies/terms" className="font-semibold text-moss hover:underline">
        terms
      </Link>
      .
    </p>
  );

  if (!enabled) {
    return (
      <div className="rounded-2xl border border-[#e6e1d6] bg-white p-8 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-sand text-moss">
          <PackageOpen className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.03em]">
          We could not find that order
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          This confirmation link is missing its order reference. If you placed an order,
          sign in to view it in your account.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/products" className={buttonStyles({ className: "rounded-[28px]" })}>
            Continue shopping
          </Link>
          <Link
            href="/account"
            className={buttonStyles({ variant: "secondary", className: "rounded-[28px]" })}
          >
            View your orders
          </Link>
        </div>
        <div className="mt-6">{policyLinks}</div>
      </div>
    );
  }

  if (query.isLoading) {
    return (
      <div className="flex flex-col gap-4">
        <div className="h-40 animate-pulse rounded-2xl border border-[#e6e1d6] bg-white" />
        <div className="h-64 animate-pulse rounded-2xl border border-[#e6e1d6] bg-white" />
      </div>
    );
  }

  if (query.isError) {
    const error = query.error as Error & { status?: number };
    const notFound = error?.status === 404 || error?.status === 400;
    return (
      <div className="rounded-2xl border border-[#e6e1d6] bg-white p-8 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-sand text-moss">
          {notFound ? (
            <PackageOpen className="h-6 w-6" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-6 w-6" aria-hidden="true" />
          )}
        </span>
        <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.03em]">
          {notFound ? "Order not found" : "We could not load your order"}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          {notFound
            ? "This confirmation link is invalid or has expired. If you have an account, sign in to view your orders."
            : "Check your connection and try again."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {notFound ? (
            <Link
              href="/account"
              className={buttonStyles({ className: "rounded-[28px]" })}
            >
              View your orders
            </Link>
          ) : (
            <Button className="rounded-[28px]" onClick={() => void query.refetch()}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </Button>
          )}
          <Link
            href="/products"
            className={buttonStyles({ variant: "secondary", className: "rounded-[28px]" })}
          >
            Continue shopping
          </Link>
        </div>
        <div className="mt-6">{policyLinks}</div>
      </div>
    );
  }

  const order = query.data?.order;
  if (!order) {
    return null;
  }

  const isPending = order.status === "PAYMENT_PENDING" || order.status === "PENDING";
  const dateLabel = new Date(order.createdAt).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-2xl border border-[#e6e1d6] bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${
                order.status === "CANCELLED"
                  ? "bg-[#f9dfe5] text-berry"
                  : isPending
                    ? "bg-[#fbefd2] text-[#7a5410]"
                    : "bg-lime text-ink"
              }`}
            >
              <StatusIcon status={order.status} />
            </span>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">
                Order confirmation
              </p>
              <h1 className="mt-1 font-display text-3xl font-extrabold tracking-[-0.04em]">
                {order.orderNumber}
              </h1>
              <p className="mt-1.5 text-sm text-muted">
                Placed {dateLabel} · {order.itemCount} item
                {order.itemCount === 1 ? "" : "s"}
              </p>
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <Badge tone={orderStatusTone(order.status)}>
              {order.status.replaceAll("_", " ")}
            </Badge>
            {order.paymentMethod ? (
              <span className="text-xs text-muted">
                {PAYMENT_METHOD_LABELS[order.paymentMethod] ?? order.paymentMethod}
                {order.paymentStatus
                  ? ` · ${PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}`
                  : ""}
              </span>
            ) : null}
          </div>
        </div>

        <p
          className="mt-5 rounded-xl bg-cream px-4 py-3 text-sm leading-6 text-ink"
          role="status"
        >
          {confirmationMessage(order)}
        </p>

        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/products" className={buttonStyles({ className: "rounded-[28px]" })}>
            Continue shopping
          </Link>
          <Button
            variant="secondary"
            className="rounded-[28px]"
            onClick={() => void query.refetch()}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh status
          </Button>
        </div>
      </section>

      <section className="rounded-2xl border border-[#e6e1d6] bg-white p-6 sm:p-7">
        <h2 className="font-display text-xl font-bold tracking-[-0.03em]">Order summary</h2>
        <ul className="mt-4 flex flex-col gap-3">
          {order.items.map((item, index) => (
            <li
              key={`${order.id}-${index}`}
              className="flex items-center justify-between gap-3 border-b border-[#efeae0] pb-3 text-sm last:border-b-0 last:pb-0"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink">{item.name}</span>
                <span className="block text-xs text-muted">
                  {item.variantName !== "Default" ? `${item.variantName} · ` : ""}
                  Qty {item.quantity}
                </span>
              </span>
              <span className="shrink-0 font-semibold text-ink">
                {formatMinor(item.totalMinor, order.currency)}
              </span>
            </li>
          ))}
        </ul>
        <dl className="mt-5 space-y-2.5 border-t border-[#efeae0] pt-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Subtotal</dt>
            <dd className="font-semibold">
              {formatMinor(order.subtotalMinor, order.currency)}
            </dd>
          </div>
          {order.discountMinor > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted">Discount</dt>
              <dd className="font-semibold">
                −{formatMinor(order.discountMinor, order.currency)}
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between">
            <dt className="text-muted">Delivery</dt>
            <dd className="font-semibold">
              {order.shippingMinor === 0
                ? "Free"
                : formatMinor(order.shippingMinor, order.currency)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Estimated tax (18%)</dt>
            <dd className="font-semibold">{formatMinor(order.taxMinor, order.currency)}</dd>
          </div>
          <div className="flex items-baseline justify-between border-t border-[#efeae0] pt-3">
            <dt className="font-bold">Total</dt>
            <dd className="font-display text-2xl font-extrabold tracking-[-0.03em]">
              {formatMinor(order.totalMinor, order.currency)}
            </dd>
          </div>
        </dl>
        {order.status === "DEMO_PLACED" ? (
          <p className="mt-4 rounded-xl bg-cream px-3.5 py-2.5 text-[11px] leading-4 text-muted">
            No real payment or shipment.
            {order.demoDeliveryWindow
              ? ` Simulated delivery estimate: ${order.demoDeliveryWindow.etaFrom} to ${order.demoDeliveryWindow.etaTo}.`
              : " No delivery estimate was recorded."}
          </p>
        ) : null}
      </section>

      {policyLinks}
    </div>
  );
}
