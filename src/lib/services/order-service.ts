import { randomBytes } from "node:crypto";
import { Prisma, type OrderStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { safeCompare, sha256Hex } from "@/lib/crypto";
import { conflict, notFound } from "@/lib/errors";
import {
  calculateTotals,
  decimalToMinor,
  fromMinorUnits,
  type PricingLine,
} from "@/lib/money";
import {
  canTransitionFulfillment,
  isPaidLikeStatus,
  isUnpaidStatus,
} from "@/lib/domain/orders";
import {
  cancelUnpaidOrder,
  consumeReservations,
  reserveInventory,
} from "@/lib/services/inventory-service";
import { enqueueOutbox } from "@/lib/services/outbox";
import { writeAuditLog } from "@/lib/services/audit-service";
import type { AddressInput, PaymentMethod } from "@/lib/validation/schemas";
import type { AppRole } from "@/lib/auth/types";
import { readDemoDeliveryWindow, type DemoDeliveryWindow } from "@/lib/domain/demo-order";
import type { DemoDeliveryEstimate } from "@/lib/services/shipping-service";

const PAYMENT_METHOD_PROVIDERS: Record<PaymentMethod, string> = {
  card: "stripe",
  upi: "razorpay",
  cod: "cod",
  demo: "demo",
};

export function paymentProviderForMethod(method: PaymentMethod): string {
  return PAYMENT_METHOD_PROVIDERS[method];
}

export function minorToDecimal(minor: number): Prisma.Decimal {
  return new Prisma.Decimal(minor).div(100);
}

export function generateOrderNumber(): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const random = randomBytes(3).toString("hex").toUpperCase();
  return `SG-${stamp}-${random}`;
}

function toJsonObject(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export interface NewOrderItem {
  productId: string;
  variantId: string;
  name: string;
  variantName: string;
  sku: string;
  unitPriceMinor: number;
  quantity: number;
}

export interface CreatePendingOrderInput {
  userId: string | null;
  guestAccessTokenHash?: string | null;
  email: string;
  currency: string;
  items: NewOrderItem[];
  shippingAddress: AddressInput;
  billingAddress?: AddressInput;
  notes?: string;
  expiresAt: Date;
  paymentMethod?: PaymentMethod;
  provider?: string;
}

function resolvePaymentProvider(input: {
  provider?: string;
  paymentMethod?: PaymentMethod;
}): string {
  const explicit = input.provider?.trim().toLowerCase();
  if (explicit) return explicit;
  if (input.paymentMethod) return paymentProviderForMethod(input.paymentMethod);
  return "stripe";
}

export interface CreatedOrder {
  orderId: string;
  orderNumber: string;
  subtotalMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
}

export async function createPendingOrder(
  tx: Prisma.TransactionClient,
  input: CreatePendingOrderInput,
): Promise<CreatedOrder> {
  if (input.items.length === 0) throw conflict("Cannot create an order with no items");
  const pricingLines: PricingLine[] = input.items.map((item) => ({
    unitPriceMinor: item.unitPriceMinor,
    quantity: item.quantity,
  }));
  const totals = calculateTotals(pricingLines);
  const orderNumber = generateOrderNumber();
  const provider = resolvePaymentProvider(input);

  const order = await tx.order.create({
    data: {
      orderNumber,
      userId: input.userId,
      guestAccessTokenHash: input.guestAccessTokenHash ?? null,
      status: "PAYMENT_PENDING",
      currency: input.currency,
      subtotal: minorToDecimal(totals.subtotalMinor),
      discountTotal: minorToDecimal(totals.discountMinor),
      shippingTotal: minorToDecimal(totals.shippingMinor),
      taxTotal: minorToDecimal(totals.taxMinor),
      grandTotal: minorToDecimal(totals.totalMinor),
      shippingAddress: toJsonObject(input.shippingAddress),
      billingAddress: input.billingAddress
        ? toJsonObject(input.billingAddress)
        : undefined,
      email: input.email,
      notes: input.notes?.trim() ? input.notes.trim() : null,
    },
    select: { id: true, orderNumber: true },
  });

  const reservations: { orderItemId: string; variantId: string; quantity: number }[] = [];
  for (const item of input.items) {
    const orderItem = await tx.orderItem.create({
      data: {
        orderId: order.id,
        productId: item.productId,
        variantId: item.variantId,
        name: item.name,
        sku: item.sku,
        variantName: item.variantName,
        unitPrice: minorToDecimal(item.unitPriceMinor),
        quantity: item.quantity,
        total: minorToDecimal(item.unitPriceMinor * item.quantity),
      },
      select: { id: true },
    });
    reservations.push({
      orderItemId: orderItem.id,
      variantId: item.variantId,
      quantity: item.quantity,
    });
  }

  await reserveInventory(tx, order.id, reservations, input.expiresAt);

  await tx.payment.create({
    data: {
      orderId: order.id,
      provider,
      status: "PENDING",
      amount: minorToDecimal(totals.totalMinor),
      currency: input.currency,
    },
  });

  await tx.orderEvent.create({
    data: {
      orderId: order.id,
      type: "order.created",
      message: "Order created and inventory reserved",
    },
  });

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    subtotalMinor: totals.subtotalMinor,
    shippingMinor: totals.shippingMinor,
    taxMinor: totals.taxMinor,
    totalMinor: totals.totalMinor,
  };
}

export interface ConfirmCodOrderInput {
  orderId: string;
  orderNumber: string;
  userId: string | null;
  email: string;
}

/**
 * Confirms a Cash on Delivery order inside the placement transaction:
 * inventory reservations are consumed immediately (there is no gateway
 * payment to wait for) and the order moves to PROCESSING so it can never be
 * released by the unpaid-order cancellation or reservation-expiry sweeper.
 */
export async function confirmCodOrder(
  tx: Prisma.TransactionClient,
  input: ConfirmCodOrderInput,
): Promise<void> {
  const claimed = await tx.order.updateMany({
    where: { id: input.orderId, status: "PAYMENT_PENDING" },
    data: { status: "PROCESSING" },
  });
  if (claimed.count !== 1) {
    throw conflict("Order can no longer be confirmed for Cash on Delivery");
  }
  await consumeReservations(tx, input.orderId);
  await tx.orderEvent.create({
    data: {
      orderId: input.orderId,
      type: "order.cod_confirmed",
      message: "Cash on Delivery order confirmed; inventory confirmed",
    },
  });
}

export async function confirmDemoOrder(
  tx: Prisma.TransactionClient,
  input: { orderId: string; estimate: DemoDeliveryEstimate | null },
): Promise<void> {
  const claimed = await tx.order.updateMany({
    where: { id: input.orderId, status: "PAYMENT_PENDING", paidAt: null },
    data: { status: "DEMO_PLACED" },
  });
  if (claimed.count !== 1) throw conflict("Order can no longer be confirmed");
  const receipt = await tx.payment.updateMany({
    where: { orderId: input.orderId, provider: "demo", status: "PENDING" },
    data: {
      status: "SUCCEEDED",
      amount: minorToDecimal(0),
      rawPayload: { simulated: true, chargedMinor: 0 },
    },
  });
  if (receipt.count !== 1) throw conflict("Demo payment receipt is unavailable");
  await consumeReservations(tx, input.orderId);
  await tx.orderEvent.create({
    data: {
      orderId: input.orderId,
      type: "demo.order_placed",
      message: "Demo payment completed. No money was collected and no shipment will be created.",
      metadata: {
        simulated: true,
        chargedMinor: 0,
        ...(input.estimate ?? {}),
      },
    },
  });
}

export type MarkPaidOutcome =
  | { applied: true; orderId: string; orderNumber: string }
  | {
      applied: false;
      reason: "already_paid" | "order_cancelled" | "payment_mismatch";
      orderId: string;
    };

export async function markOrderPaid(
  orderId: string,
  details: {
    amountMinor: number | null;
    currency: string | null;
    provider?: string;
    providerSessionId?: string | null;
    providerPaymentIntentId?: string | null;
    rawPayload?: Prisma.InputJsonValue;
  },
): Promise<MarkPaidOutcome> {
  return db().$transaction(async (tx): Promise<MarkPaidOutcome> => {
    const rows = await tx.$queryRaw<
      {
        status: string;
        orderNumber: string;
        userId: string | null;
        email: string;
        grandTotal: Prisma.Decimal;
        currency: string;
      }[]
    >`
      SELECT "status"::text AS "status", "orderNumber", "userId", "email", "grandTotal", "currency"
      FROM "Order"
      WHERE "id" = ${orderId}
      FOR UPDATE
    `;
    const order = rows[0];
    if (!order) throw notFound("Order not found");

    if (isPaidLikeStatus(order.status)) {
      return { applied: false, reason: "already_paid", orderId };
    }
    if (order.status === "CANCELLED") {
      return { applied: false, reason: "order_cancelled", orderId };
    }
    if (!isUnpaidStatus(order.status)) {
      return { applied: false, reason: "already_paid", orderId };
    }

    const provider = details.provider?.trim().toLowerCase();
    if (provider === "demo") return { applied: false, reason: "payment_mismatch", orderId };
    const payment = await tx.payment.findFirst({
      where: provider
        ? { orderId, provider }
        : {
            orderId,
            provider: { not: "demo" },
            status: { in: ["PENDING", "REQUIRES_ACTION", "PROCESSING"] },
          },
      orderBy: { createdAt: "desc" },
      select: { id: true, amount: true, currency: true },
    });
    const paidCurrency = details.currency?.toLowerCase();
    const orderCurrency = order.currency.toLowerCase();
    const matchesOrder =
      payment !== null &&
      details.amountMinor !== null &&
      paidCurrency !== undefined &&
      decimalToMinor(order.grandTotal) === details.amountMinor &&
      decimalToMinor(payment.amount) === details.amountMinor &&
      orderCurrency === paidCurrency &&
      payment.currency.toLowerCase() === paidCurrency;

    if (!matchesOrder) {
      if (payment) {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: "FAILED",
            providerSessionId: details.providerSessionId ?? undefined,
            providerPaymentIntentId: details.providerPaymentIntentId ?? undefined,
            rawPayload: details.rawPayload,
            failureReason: "Payment amount or currency did not match the order",
          },
        });
      }
      return { applied: false, reason: "payment_mismatch", orderId };
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "SUCCEEDED",
        providerSessionId: details.providerSessionId ?? undefined,
        providerPaymentIntentId: details.providerPaymentIntentId ?? undefined,
        rawPayload: details.rawPayload,
        failureReason: null,
      },
    });

    await consumeReservations(tx, orderId);

    await tx.order.update({
      where: { id: orderId },
      data: { status: "PAID", paidAt: new Date() },
    });
    await tx.orderEvent.create({
      data: {
        orderId,
        type: "payment.succeeded",
        message: "Payment verified by webhook; inventory confirmed",
      },
    });
    if (order.userId) {
      await enqueueOutbox(tx, "order.paid", {
        orderId,
        orderNumber: order.orderNumber,
        userId: order.userId,
        email: order.email,
      });
    }

    return { applied: true, orderId, orderNumber: order.orderNumber };
  });
}

export async function handleFullRefund(
  orderId: string,
  details: { providerPaymentIntentId?: string | null; rawPayload?: Prisma.InputJsonValue },
): Promise<{ applied: boolean }> {
  return db().$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; userId: string | null }[]>`
      SELECT "status"::text AS "status", "userId" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE
    `;
    const order = rows[0];
    if (!order) throw notFound("Order not found");
    if (order.status === "REFUNDED") return { applied: false };
    if (!isPaidLikeStatus(order.status)) return { applied: false };

    const payment = await tx.payment.findFirst({
      where: { orderId, provider: "stripe" },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true },
    });
    if (!payment || payment.status !== "SUCCEEDED") return { applied: false };
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, status: "SUCCEEDED" },
      data: {
        status: "REFUNDED",
        providerPaymentIntentId: details.providerPaymentIntentId ?? undefined,
        rawPayload: details.rawPayload,
      },
    });
    if (claimed.count === 0) return { applied: false };

    const items = await tx.orderItem.findMany({
      where: { orderId },
      select: { variantId: true, quantity: true },
    });
    for (const item of items) {
      await tx.productVariant.updateMany({
        where: { id: item.variantId },
        data: { stock: { increment: item.quantity } },
      });
    }

    await tx.order.update({
      where: { id: orderId },
      data: { status: "REFUNDED" },
    });
    await tx.orderEvent.create({
      data: {
        orderId,
        type: "payment.refunded",
        message: "Full refund confirmed; items restocked",
      },
    });
    if (order.userId) {
      await enqueueOutbox(tx, "order.refunded", {
        orderId,
        userId: order.userId,
      });
    }
    return { applied: true };
  });
}

export async function updateFulfillmentStatus(
  orderId: string,
  nextStatus: "PROCESSING" | "SHIPPED" | "DELIVERED",
  actor: { id: string; role: AppRole; ip?: string },
): Promise<{ id: string; status: string; orderNumber: string }> {
  const result = await db().$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; orderNumber: string }[]>`
      SELECT "status"::text AS "status", "orderNumber" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE
    `;
    const order = rows[0];
    if (!order) throw notFound("Order not found");
    if (!canTransitionFulfillment(order.status, nextStatus)) {
      throw conflict(`Cannot move an order from ${order.status} to ${nextStatus}`);
    }
    const updated = await tx.order.update({
      where: { id: orderId },
      data: { status: nextStatus },
      select: { id: true, status: true, orderNumber: true },
    });
    await tx.orderEvent.create({
      data: {
        orderId,
        type: `order.${nextStatus.toLowerCase()}`,
        message: `Order marked ${nextStatus.toLowerCase()}`,
        metadata: { actorId: actor.id },
      },
    });
    return updated;
  });
  await writeAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "order.status.update",
    entityType: "Order",
    entityId: orderId,
    metadata: { status: nextStatus },
    ip: actor.ip,
  });
  return result;
}

export async function retryCancelUnpaid(orderId: string): Promise<boolean> {
  const outcome = await cancelUnpaidOrder(orderId, "cancelled");
  return outcome.cancelled;
}

interface OrderItemView {
  name: string;
  variantName: string;
  sku: string;
  quantity: number;
  unitPrice: Prisma.Decimal;
  total: Prisma.Decimal;
  product: { images: { url: string; alt: string }[] };
}

function mapItem(item: OrderItemView) {
  return {
    name: item.name,
    variantName: item.variantName,
    sku: item.sku,
    quantity: item.quantity,
    unitPriceMinor: decimalToMinor(item.unitPrice),
    totalMinor: decimalToMinor(item.total),
    image: item.product.images[0]?.url ?? null,
    imageAlt: item.product.images[0]?.alt ?? item.name,
  };
}

export async function listOrdersForUser(userId: string, limit = 50) {
  const orders = await db().order.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      items: {
        include: {
          product: {
            select: {
              images: { orderBy: { position: "asc" }, take: 1, select: { url: true, alt: true } },
            },
          },
        },
      },
      events: {
        where: { type: "demo.order_placed" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { type: true, metadata: true },
      },
    },
  });
  return orders.map((order) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    currency: order.currency,
    subtotalMinor: decimalToMinor(order.subtotal),
    shippingMinor: decimalToMinor(order.shippingTotal),
    taxMinor: decimalToMinor(order.taxTotal),
    totalMinor: decimalToMinor(order.grandTotal),
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    demoDeliveryWindow: order.status === "DEMO_PLACED" ? readDemoDeliveryWindow(order.events) : null,
    items: order.items.map(mapItem),
    shippingAddress: order.shippingAddress as AddressInput,
  }));
}

export async function getOrderForUser(userId: string, orderId: string) {
  const order = await db().order.findFirst({
    where: { id: orderId, userId },
    include: {
      items: {
        include: {
          product: {
            select: {
              images: { orderBy: { position: "asc" }, take: 1, select: { url: true, alt: true } },
            },
          },
        },
      },
      events: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!order) throw notFound("Order not found");
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    currency: order.currency,
    subtotalMinor: decimalToMinor(order.subtotal),
    discountMinor: decimalToMinor(order.discountTotal),
    shippingMinor: decimalToMinor(order.shippingTotal),
    taxMinor: decimalToMinor(order.taxTotal),
    totalMinor: decimalToMinor(order.grandTotal),
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    email: order.email,
    demoDeliveryWindow: order.status === "DEMO_PLACED" ? readDemoDeliveryWindow(order.events) : null,
    items: order.items.map(mapItem),
    shippingAddress: order.shippingAddress as AddressInput,
    events: order.events.map((event) => ({
      type: event.type,
      message: event.message,
      createdAt: event.createdAt.toISOString(),
    })),
  };
}

export interface OrderConfirmationSummary {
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
  demoDeliveryWindow: DemoDeliveryWindow | null;
}

/**
 * Returns a minimal, PII-free order summary for the confirmation page when
 * either the guest access token matches the order hash or a signed-in user
 * owns the order. Access mismatches resolve as not found.
 */
export async function getOrderConfirmation(input: {
  orderId: string;
  access?: string | null;
  userId?: string | null;
}): Promise<OrderConfirmationSummary> {
  const order = await db().order.findUnique({
    where: { id: input.orderId },
    include: {
      items: {
        orderBy: { name: "asc" },
        select: {
          name: true,
          variantName: true,
          quantity: true,
          unitPrice: true,
          total: true,
        },
      },
      payments: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { provider: true, status: true },
      },
      events: {
        where: { type: "demo.order_placed" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { type: true, metadata: true },
      },
    },
  });
  if (!order) throw notFound("Order not found");

  const tokenHash = input.access ? sha256Hex(input.access) : null;
  const guestMatches = Boolean(
    tokenHash &&
      order.userId === null &&
      order.guestAccessTokenHash &&
      safeCompare(tokenHash, order.guestAccessTokenHash),
  );
  const userMatches = Boolean(
    input.userId && order.userId && input.userId === order.userId,
  );
  if (!guestMatches && !userMatches) {
    throw notFound("Order not found");
  }

  const payment = order.payments[0];
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    currency: order.currency,
    subtotalMinor: decimalToMinor(order.subtotal),
    discountMinor: decimalToMinor(order.discountTotal),
    shippingMinor: decimalToMinor(order.shippingTotal),
    taxMinor: decimalToMinor(order.taxTotal),
    totalMinor: decimalToMinor(order.grandTotal),
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    items: order.items.map((item) => ({
      name: item.name,
      variantName: item.variantName,
      quantity: item.quantity,
      unitPriceMinor: decimalToMinor(item.unitPrice),
      totalMinor: decimalToMinor(item.total),
    })),
    paymentMethod: payment?.provider ?? null,
    paymentStatus: payment?.provider === "demo" ? "SIMULATED" : payment?.status ?? null,
    demoDeliveryWindow: order.status === "DEMO_PLACED" ? readDemoDeliveryWindow(order.events) : null,
  };
}

export async function listOrdersForAdmin(options: {
  page: number;
  limit: number;
  status?: OrderStatus;
}) {
  const where: Prisma.OrderWhereInput = options.status ? { status: options.status } : {};
  const [orders, total] = await Promise.all([
    db().order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (options.page - 1) * options.limit,
      take: options.limit,
      include: {
        user: { select: { email: true, name: true } },
        items: { select: { quantity: true, name: true } },
        payments: { select: { status: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    }),
    db().order.count({ where }),
  ]);
  return {
    orders: orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      totalMinor: decimalToMinor(order.grandTotal),
      currency: order.currency,
      createdAt: order.createdAt.toISOString(),
      customerEmail: order.email,
      customerName: order.user?.name ?? "Guest",
      itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
      paymentStatus: order.status === "DEMO_PLACED" ? "SIMULATED" : order.payments[0]?.status ?? "PENDING",
    })),
    total,
    page: options.page,
    limit: options.limit,
    totalPages: Math.max(1, Math.ceil(total / options.limit)),
  };
}

export function formatAddressLine(address: AddressInput): string {
  return [
    address.line1,
    address.line2,
    address.city,
    address.state,
    address.postalCode,
    address.country,
  ]
    .filter(Boolean)
    .join(", ");
}

export function minorTotalToDisplay(minor: number): number {
  return fromMinorUnits(minor);
}
