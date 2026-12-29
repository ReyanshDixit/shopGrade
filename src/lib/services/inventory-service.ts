import { Prisma, type ReservationStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { conflict } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { metrics } from "@/lib/metrics";
import { outboxEventData } from "@/lib/services/outbox";

export interface ReservationInput {
  orderItemId: string;
  variantId: string;
  quantity: number;
}

export async function reserveInventory(
  tx: Prisma.TransactionClient,
  orderId: string,
  reservations: ReservationInput[],
  expiresAt: Date,
): Promise<void> {
  const sorted = [...reservations].sort((a, b) =>
    a.variantId.localeCompare(b.variantId),
  );
  for (const reservation of sorted) {
    const updated = await tx.$executeRaw`
      UPDATE "ProductVariant"
      SET "reserved" = "reserved" + ${reservation.quantity}, "updatedAt" = NOW()
      WHERE "id" = ${reservation.variantId}
        AND "isActive" = true
        AND ("stock" - "reserved") >= ${reservation.quantity}
    `;
    if (Number(updated) !== 1) {
      throw conflict("One or more items are no longer available in the requested quantity", {
        variantId: reservation.variantId,
      });
    }
    await tx.inventoryReservation.create({
      data: {
        orderId,
        orderItemId: reservation.orderItemId,
        variantId: reservation.variantId,
        quantity: reservation.quantity,
        expiresAt,
        status: "RESERVED",
      },
    });
    metrics.inventoryReservations.inc({ action: "reserved" });
  }
}

export async function consumeReservations(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<number> {
  const reservations = await tx.inventoryReservation.findMany({
    where: { orderId, status: "RESERVED" },
    orderBy: { variantId: "asc" },
  });
  let consumed = 0;
  for (const reservation of reservations) {
    const claimed = await tx.inventoryReservation.updateMany({
      where: { id: reservation.id, status: "RESERVED" },
      data: { status: "CONSUMED" },
    });
    if (claimed.count === 0) continue;
    const updated = await tx.$executeRaw`
      UPDATE "ProductVariant"
      SET "stock" = "stock" - ${reservation.quantity},
          "reserved" = "reserved" - ${reservation.quantity},
          "updatedAt" = NOW()
      WHERE "id" = ${reservation.variantId}
        AND "reserved" >= ${reservation.quantity}
        AND "stock" >= ${reservation.quantity}
    `;
    if (Number(updated) !== 1) {
      throw new Error(
        `Inventory invariant violated while consuming reservation ${reservation.id}`,
      );
    }
    consumed += 1;
    metrics.inventoryReservations.inc({ action: "consumed" });
  }
  return consumed;
}

export async function releaseReservations(
  tx: Prisma.TransactionClient,
  orderId: string,
  targetStatus: Extract<ReservationStatus, "RELEASED" | "EXPIRED">,
): Promise<number> {
  const reservations = await tx.inventoryReservation.findMany({
    where: { orderId, status: "RESERVED" },
    orderBy: { variantId: "asc" },
  });
  let released = 0;
  for (const reservation of reservations) {
    const claimed = await tx.inventoryReservation.updateMany({
      where: { id: reservation.id, status: "RESERVED" },
      data: { status: targetStatus },
    });
    if (claimed.count === 0) continue;
    const updated = await tx.$executeRaw`
      UPDATE "ProductVariant"
      SET "reserved" = "reserved" - ${reservation.quantity}, "updatedAt" = NOW()
      WHERE "id" = ${reservation.variantId}
        AND "reserved" >= ${reservation.quantity}
    `;
    if (Number(updated) !== 1) {
      throw new Error(
        `Inventory invariant violated while releasing reservation ${reservation.id}`,
      );
    }
    released += 1;
    metrics.inventoryReservations.inc({
      action: targetStatus === "EXPIRED" ? "expired" : "released",
    });
  }
  return released;
}

export type CancelUnpaidOutcome =
  | { cancelled: true; released: number }
  | { cancelled: false; reason: "not_found" | "already_final" };

export async function cancelUnpaidOrder(
  orderId: string,
  reason: string,
  targetStatus: Extract<ReservationStatus, "RELEASED" | "EXPIRED"> = "RELEASED",
): Promise<CancelUnpaidOutcome> {
  return db().$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; orderNumber: string; userId: string }[]>`
      SELECT "status"::text AS "status", "orderNumber", "userId"
      FROM "Order"
      WHERE "id" = ${orderId}
      FOR UPDATE
    `;
    const order = rows[0];
    if (!order) return { cancelled: false, reason: "not_found" } as const;
    if (order.status !== "PENDING" && order.status !== "PAYMENT_PENDING") {
      return { cancelled: false, reason: "already_final" } as const;
    }
    const released = await releaseReservations(tx, orderId, targetStatus);
    await tx.payment.updateMany({
      where: { orderId, status: { in: ["PENDING", "REQUIRES_ACTION", "PROCESSING"] } },
      data: { status: "CANCELLED", failureReason: reason },
    });
    await tx.order.update({
      where: { id: orderId },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    await tx.orderEvent.create({
      data: {
        orderId,
        type: "order.cancelled",
        message: `Order cancelled: ${reason}`,
        metadata: { reason },
      },
    });
    await tx.outboxEvent.create({
      data: outboxEventData("order.cancelled", {
        orderId,
        orderNumber: order.orderNumber,
        userId: order.userId,
        reason,
      }),
    });
    return { cancelled: true, released } as const;
  });
}

export async function expireReservations(limit = 100): Promise<number> {
  const now = new Date();
  const expired = await db().inventoryReservation.findMany({
    where: { status: "RESERVED", expiresAt: { lte: now } },
    select: { orderId: true },
    distinct: ["orderId"],
    take: limit,
  });

  let cancelledCount = 0;
  for (const entry of expired) {
    try {
      const outcome = await cancelUnpaidOrder(entry.orderId, "reservation_expired", "EXPIRED");
      if (outcome.cancelled) cancelledCount += 1;
    } catch (error) {
      logger.error(
        {
          orderId: entry.orderId,
          err: error instanceof Error ? error.message : String(error),
        },
        "failed to expire reservation",
      );
    }
  }
  return cancelledCount;
}
