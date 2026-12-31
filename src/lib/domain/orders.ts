export type OrderStatusValue =
  | "PENDING"
  | "PAYMENT_PENDING"
  | "PAID"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "REFUNDED"
  | "DEMO_PLACED";

export const FULFILLMENT_TRANSITIONS: Record<string, readonly OrderStatusValue[]> = {
  PAID: ["PROCESSING"],
  PROCESSING: ["SHIPPED"],
  SHIPPED: ["DELIVERED"],
};

export const PAID_LIKE_STATUSES: readonly OrderStatusValue[] = [
  "PAID",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "REFUNDED",
];

export const UNPAID_STATUSES: readonly OrderStatusValue[] = [
  "PENDING",
  "PAYMENT_PENDING",
];

export function canTransitionFulfillment(
  from: string,
  to: string,
): boolean {
  const allowed = FULFILLMENT_TRANSITIONS[from];
  return Boolean(allowed && allowed.includes(to as OrderStatusValue));
}

export function isPaidLikeStatus(status: string): boolean {
  return PAID_LIKE_STATUSES.includes(status as OrderStatusValue);
}

export function isUnpaidStatus(status: string): boolean {
  return UNPAID_STATUSES.includes(status as OrderStatusValue);
}

export function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    PENDING: "Pending",
    PAYMENT_PENDING: "Awaiting payment",
    PAID: "Paid",
    PROCESSING: "Processing",
    SHIPPED: "Shipped",
    DELIVERED: "Delivered",
    CANCELLED: "Cancelled",
    REFUNDED: "Refunded",
    DEMO_PLACED: "Demo order placed",
  };
  return labels[status] ?? status;
}
