import { db } from "@/lib/db";
import { decimalToMinor } from "@/lib/money";
import type { SessionUser } from "@/lib/auth/types";
import type { ParsedAssistantQuery } from "@/lib/ai/query-parser";
import type { AssistantOrder } from "@/lib/ai/types";

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  PAYMENT_PENDING: "Payment pending",
  PAID: "Paid",
  PROCESSING: "Processing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: "payment pending",
  REQUIRES_ACTION: "payment action required",
  PROCESSING: "payment processing",
  SUCCEEDED: "paid",
  FAILED: "payment failed",
  CANCELLED: "payment cancelled",
  REFUNDED: "refunded",
};

const PAYMENT_PROVIDER_LABELS: Record<string, string> = {
  stripe: "card (Stripe)",
  razorpay: "UPI (Razorpay)",
  cod: "Cash on Delivery",
};

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status] ?? status.replace(/_/g, " ").toLowerCase();
}

export function orderStatusExplanation(status: string, paymentStatus: string | null): string {
  switch (status) {
    case "PAYMENT_PENDING":
      return "Payment has not been confirmed yet. Inventory is reserved for 35 minutes, after which an unpaid order is cancelled automatically. If you already paid, it can take a few moments for the payment webhook to confirm the order.";
    case "PAID":
    case "PROCESSING":
      return "The order is confirmed and being prepared for dispatch. Orders are usually handed to the courier within 24–48 business hours.";
    case "SHIPPED":
      return "The parcel has been handed to the courier. Metro deliveries usually arrive in 2–4 business days after dispatch and other cities in 4–7 business days; tracking details are in Your account → Orders.";
    case "DELIVERED":
      return "The order was marked delivered. If you need a return or exchange, most items can be returned within 7 days of delivery.";
    case "CANCELLED":
      return paymentStatus === "REFUNDED"
        ? "The order was cancelled and the refund has been processed."
        : "The order was cancelled. Prepaid amounts are refunded to the original payment method within 5–7 business days after initiation.";
    case "REFUNDED":
      return "The order has been refunded. Bank settlement usually takes 5–7 business days after the refund was initiated.";
    case "PENDING":
      return "The order has been created and is awaiting the next step.";
    default:
      return "";
  }
}

export interface OrderGroundingResult {
  requiresLogin: boolean;
  orders: AssistantOrder[];
  /** True when the query targeted a specific order number that was not found for this user. */
  notFoundForUser: boolean;
}

interface OrderRow {
  id: string;
  orderNumber: string;
  status: string;
  currency: string;
  grandTotal: { toString(): string } | number | string;
  createdAt: Date | string;
  items?: {
    name: string;
    variantName: string;
    quantity: number;
    total: { toString(): string } | number | string;
  }[];
  payments?: { provider?: string | null; status?: string | null }[];
}

export function mapOrderRow(order: OrderRow): AssistantOrder {
  const items = order.items ?? [];
  const payment = order.payments?.[0];
  const paymentStatus = payment?.status ?? null;
  const providerLabel = payment?.provider
    ? PAYMENT_PROVIDER_LABELS[payment.provider] ?? payment.provider
    : null;
  const paymentLabel = paymentStatus
    ? `${PAYMENT_STATUS_LABELS[paymentStatus] ?? paymentStatus.toLowerCase()}${
        providerLabel ? ` · ${providerLabel}` : ""
      }`
    : null;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    statusLabel: orderStatusLabel(order.status),
    paymentStatus: paymentLabel,
    paymentStatusCode: paymentStatus,
    totalMinor: decimalToMinor(order.grandTotal),
    currency: order.currency,
    createdAt:
      order.createdAt instanceof Date ? order.createdAt.toISOString() : String(order.createdAt),
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    items: items.map((item) => ({
      name: item.name,
      variantName: item.variantName,
      quantity: item.quantity,
      totalMinor: decimalToMinor(item.total),
    })),
    href: `/account?order=${encodeURIComponent(order.id)}`,
  };
}

/**
 * Reads order history strictly scoped to the signed-in user's session.
 * Unauthenticated requests never hit the database and can never see orders.
 */
export async function getOrderGrounding(
  parsed: ParsedAssistantQuery,
  user: SessionUser | null,
): Promise<OrderGroundingResult> {
  if (!user) {
    return { requiresLogin: true, orders: [], notFoundForUser: false };
  }

  const where: { userId: string; orderNumber?: string } = { userId: user.id };
  if (parsed.orderNumber) where.orderNumber = parsed.orderNumber;

  const rows = (await db().order.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: parsed.orderScope === "all" ? 5 : 1,
    include: {
      items: {
        select: { name: true, variantName: true, quantity: true, total: true },
      },
      payments: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { provider: true, status: true },
      },
    },
  })) as unknown as OrderRow[];

  return {
    requiresLogin: false,
    orders: rows.map(mapOrderRow),
    notFoundForUser: Boolean(parsed.orderNumber) && rows.length === 0,
  };
}
