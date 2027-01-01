"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageOpen } from "lucide-react";
import Link from "next/link";
import { Badge, orderStatusTone } from "@/components/ui/badge";
import { buttonStyles } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";

interface OrderItem {
  name: string;
  variantName: string;
  quantity: number;
  totalMinor: number;
  image: string | null;
  imageAlt: string;
}

interface Order {
  id: string;
  orderNumber: string;
  status: string;
  currency: string;
  totalMinor: number;
  createdAt: string;
  itemCount: number;
  items: OrderItem[];
  demoDeliveryWindow: { etaFrom: string; etaTo: string } | null;
}

const TIMELINE = [
  { key: "placed", label: "Order placed", statuses: ["DEMO_PLACED", "PENDING", "PAYMENT_PENDING", "CONFIRMED"] },
  { key: "packed", label: "Packed", statuses: ["PROCESSING"] },
  { key: "shipped", label: "Shipped", statuses: ["SHIPPED"] },
  { key: "arriving", label: "Arriving", statuses: ["OUT_FOR_DELIVERY"] },
  { key: "delivered", label: "Delivered", statuses: ["DELIVERED"] },
] as const;

function timelineStep(status: string): number {
  const index = TIMELINE.findIndex((step) => (step.statuses as readonly string[]).includes(status));
  return index === -1 ? 0 : index;
}

function OrderTimeline({ status }: { status: string }) {
  const current = timelineStep(status);
  return (
    <ol aria-label="Order tracking timeline" className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-xs">
      {TIMELINE.map((step, index) => (
        <li key={step.key} aria-current={index === current ? "step" : undefined}
          className={index <= current ? "font-bold text-moss" : "text-muted"}>
          {index < current ? "✓ " : index === current ? "● " : "○ "}{step.label}
        </li>
      ))}
    </ol>
  );
}

const TERMINAL_STATUSES = ["DELIVERED", "CANCELLED", "REFUNDED", "DEMO_PLACED"];

export function AccountOrders({ accountId, highlightOrderId }: { accountId: string; highlightOrderId?: string }) {
  const queryClient = useQueryClient();
  const [liveStatus, setLiveStatus] = useState<Record<string, string>>({});
  const { data, isLoading, isError, refetch } = useQuery<{ orders: Order[] }>({
    queryKey: ["orders", accountId],
    queryFn: () => apiFetch<{ orders: Order[] }>("/api/orders"),
    refetchInterval: highlightOrderId ? 5_000 : false,
  });

  const activeOrderId = data?.orders.find((order) =>
    order.id === highlightOrderId && !TERMINAL_STATUSES.includes(liveStatus[order.id] ?? order.status),
  )?.id ?? data?.orders.find(
    (order) => !TERMINAL_STATUSES.includes(liveStatus[order.id] ?? order.status),
  )?.id;

  useEffect(() => {
    if (!activeOrderId || typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    const connect = () => {
      source?.close();
      source = new EventSource(`/api/orders/${encodeURIComponent(activeOrderId)}/stream`);
      source.addEventListener("order", (event) => {
        try {
          const payload = JSON.parse((event as MessageEvent).data) as { id: string; status: string };
          if (payload.id !== activeOrderId) return;
          setLiveStatus((prev) => ({ ...prev, [payload.id]: payload.status }));
          void queryClient.invalidateQueries({ queryKey: ["orders", accountId] });
        } catch { /* ignore malformed event */ }
      });
    };
    const onVisibility = () => { if (document.visibilityState === "visible") connect(); };
    connect();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      source?.close();
    };
  }, [activeOrderId, accountId, queryClient]);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4">
        {[0, 1, 2].map((index) => (
          <div key={index} className="h-32 animate-pulse rounded-[28px] bg-white" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rounded-[28px] bg-white p-8 text-center">
        <p className="font-display text-lg font-bold">We could not load your orders.</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="mt-3 rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-white"
        >
          Try again
        </button>
      </div>
    );
  }

  const orders = data?.orders ?? [];
  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-[32px] bg-white px-6 py-14 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-sand text-moss">
          <PackageOpen className="h-7 w-7" aria-hidden="true" />
        </span>
        <h2 className="mt-4 font-display text-2xl font-bold tracking-[-0.03em]">You haven&apos;t placed any orders yet</h2>
        <p className="mt-2 max-w-sm text-sm text-muted">
          When you place an order it will appear here with live status updates.
        </p>
        <Link href="/products" className={buttonStyles({ className: "mt-6" })}>
          Start shopping
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {orders.map((order) => {
        const highlighted = highlightOrderId === order.id;
        const status = liveStatus[order.id] ?? order.status;
        return (
          <article
            key={order.id}
            className={`rounded-[28px] bg-white p-5 sm:p-6 ${
              highlighted ? "ring-2 ring-moss ring-offset-2 ring-offset-cream" : ""
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-muted">Order</p>
                <h3 className="font-display text-lg font-bold tracking-[-0.02em]">
                  {order.orderNumber}
                </h3>
                <p className="mt-1 text-xs text-muted">
                  Placed{" "}
                  {new Date(order.createdAt).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}{" "}
                  · {order.itemCount} item{order.itemCount === 1 ? "" : "s"}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <Badge tone={orderStatusTone(status)}>
                  {status === "DEMO_PLACED"
                    ? "Demo order placed"
                    : status.replaceAll("_", " ")}
                </Badge>
                <span className="font-display text-lg font-bold tracking-[-0.02em]">
                  {formatMinor(order.totalMinor, order.currency)}
                </span>
              </div>
            </div>
            {highlighted && (order.status === "PAYMENT_PENDING" || order.status === "PENDING") ? (
              <p className="mt-3 rounded-2xl bg-[#fbefd2] px-4 py-3 text-xs font-medium text-[#6d4a0d]">
                We are waiting for payment confirmation. This page refreshes automatically.
              </p>
            ) : null}
            <ul className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
              {order.items.map((item, index) => (
                <li key={`${order.id}-${index}`} className="flex items-center gap-3 text-sm">
                  <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-sand">
                    {item.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- order history thumbnails reference catalog CDN or presigned S3 URLs
                      <img
                        src={item.image}
                        alt={item.imageAlt}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{item.name}</span>
                    <span className="block text-xs text-muted">
                      {item.variantName !== "Default" ? `${item.variantName} · ` : ""}
                      Qty {item.quantity}
                    </span>
                  </span>
                  <span className="font-semibold">
                    {formatMinor(item.totalMinor, order.currency)}
                  </span>
                </li>
              ))}
            </ul>
            {status === "DEMO_PLACED" ? (
              <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
                No real payment or shipment.
                {order.demoDeliveryWindow
                  ? ` Simulated estimate: ${order.demoDeliveryWindow.etaFrom} to ${order.demoDeliveryWindow.etaTo}.`
                  : " No delivery estimate recorded."}
              </p>
            ) : (
              <OrderTimeline status={status} />
            )}
          </article>
        );
      })}
    </div>
  );
}
