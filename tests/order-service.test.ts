import { Prisma } from "@prisma/client";
import { beforeEach, expect, it, vi } from "vitest";
import { handleFullRefund, markOrderPaid } from "@/lib/services/order-service";

const { tx } = vi.hoisted(() => ({
  tx: {
    $queryRaw: vi.fn(),
    payment: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    productVariant: { updateMany: vi.fn() },
    order: { update: vi.fn() },
    orderEvent: { create: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => ({
  db: () => ({ $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx) }),
}));
vi.mock("@/lib/services/inventory-service", () => ({
  cancelUnpaidOrder: vi.fn(),
  consumeReservations: vi.fn(),
  reserveInventory: vi.fn(),
}));
vi.mock("@/lib/services/outbox", () => ({
  enqueueOutbox: vi.fn(),
}));
vi.mock("@/lib/services/audit-service", () => ({
  writeAuditLog: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

it("does not mark an order paid when the Stripe amount differs from the order", async () => {
  tx.$queryRaw.mockResolvedValue([
    {
      status: "PAYMENT_PENDING",
      orderNumber: "SG-ORDER",
      userId: "user-1",
      email: "customer@example.com",
      grandTotal: new Prisma.Decimal("100.00"),
      currency: "INR",
    },
  ]);
  tx.payment.findFirst.mockResolvedValue({
    id: "payment-1",
    amount: new Prisma.Decimal("100.00"),
    currency: "INR",
  });

  const result = await markOrderPaid("order-1", {
    amountMinor: 9900,
    currency: "inr",
    providerPaymentIntentId: "pi-1",
  });

  expect(result).toEqual({
    applied: false,
    reason: "payment_mismatch",
    orderId: "order-1",
  });
  expect(tx.payment.update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        status: "FAILED",
        failureReason: expect.stringContaining("did not match"),
      }),
    }),
  );
  expect(tx.order.update).not.toHaveBeenCalled();
});

it("does not mark an order paid when the Stripe currency differs from the order", async () => {
  tx.$queryRaw.mockResolvedValue([
    {
      status: "PAYMENT_PENDING",
      orderNumber: "SG-ORDER",
      userId: "user-1",
      email: "customer@example.com",
      grandTotal: new Prisma.Decimal("100.00"),
      currency: "INR",
    },
  ]);
  tx.payment.findFirst.mockResolvedValue({
    id: "payment-1",
    amount: new Prisma.Decimal("100.00"),
    currency: "INR",
  });

  const result = await markOrderPaid("order-1", {
    amountMinor: 10000,
    currency: "usd",
    providerPaymentIntentId: "pi-1",
  });

  expect(result).toEqual({
    applied: false,
    reason: "payment_mismatch",
    orderId: "order-1",
  });
  expect(tx.payment.update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ status: "FAILED" }),
    }),
  );
  expect(tx.order.update).not.toHaveBeenCalled();
});

it("does not restock a cancelled unpaid order when a refund event arrives", async () => {
  tx.$queryRaw.mockResolvedValue([
    { status: "CANCELLED", userId: "user-1" },
  ]);

  await expect(handleFullRefund("order-1", {})).resolves.toEqual({
    applied: false,
  });

  expect(tx.payment.findFirst).not.toHaveBeenCalled();
  expect(tx.productVariant.updateMany).not.toHaveBeenCalled();
});
