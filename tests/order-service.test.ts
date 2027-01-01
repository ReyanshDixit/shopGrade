import { Prisma } from "@prisma/client";
import { beforeEach, expect, it, vi } from "vitest";
import {
  confirmCodOrder,
  confirmDemoOrder,
  createPendingOrder,
  getOrderConfirmation,
  handleFullRefund,
  markOrderPaid,
} from "@/lib/services/order-service";
import {
  consumeReservations,
  reserveInventory,
} from "@/lib/services/inventory-service";
import { enqueueOutbox } from "@/lib/services/outbox";
import { sha256Hex } from "@/lib/crypto";

const { tx, dbMock } = vi.hoisted(() => ({
  tx: {
    $queryRaw: vi.fn(),
    payment: {
      create: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    productVariant: { updateMany: vi.fn() },
    order: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    orderItem: { create: vi.fn() },
    orderEvent: { create: vi.fn() },
  },
  dbMock: {
    order: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => ({
  db: () => ({
    $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx),
    order: dbMock.order,
  }),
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

const address = {
  fullName: "Test Customer",
  phone: "9876543210",
  line1: "123 Sample Road",
  city: "Pune",
  state: "Maharashtra",
  postalCode: "411001",
  country: "IN",
};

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

it("marks a Razorpay payment as paid using the matching razorpay provider", async () => {
  tx.$queryRaw.mockResolvedValue([
    {
      status: "PAYMENT_PENDING",
      orderNumber: "SG-ORDER",
      userId: null,
      email: "guest@example.com",
      grandTotal: new Prisma.Decimal("197.00"),
      currency: "INR",
    },
  ]);
  tx.payment.findFirst.mockResolvedValue({
    id: "payment-rzp",
    amount: new Prisma.Decimal("197.00"),
    currency: "INR",
  });
  tx.payment.update.mockResolvedValue({});
  tx.order.update.mockResolvedValue({});
  tx.orderEvent.create.mockResolvedValue({});

  const result = await markOrderPaid("order-1", {
    provider: "razorpay",
    amountMinor: 19700,
    currency: "inr",
    providerSessionId: "plink_1",
    providerPaymentIntentId: "pay_1",
  });

  expect(result).toEqual({
    applied: true,
    orderId: "order-1",
    orderNumber: "SG-ORDER",
  });
  expect(tx.payment.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { orderId: "order-1", provider: "razorpay" },
    }),
  );
  expect(tx.payment.update).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: "payment-rzp" },
      data: expect.objectContaining({
        status: "SUCCEEDED",
        providerSessionId: "plink_1",
        providerPaymentIntentId: "pay_1",
        failureReason: null,
      }),
    }),
  );
  expect(consumeReservations).toHaveBeenCalledWith(tx, "order-1");
  expect(tx.order.update).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: "order-1" },
      data: expect.objectContaining({ status: "PAID" }),
    }),
  );
  expect(tx.orderEvent.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ type: "payment.succeeded" }),
    }),
  );
  // Guest orders have no user relation for the email worker to address.
  expect(enqueueOutbox).not.toHaveBeenCalled();
});

it("creates a pending order with a COD payment and stores the guest access hash", async () => {
  tx.order.create.mockResolvedValue({ id: "order-1", orderNumber: "SG-TEST-0001" });
  tx.orderItem.create.mockResolvedValue({ id: "item-1" });
  tx.payment.create.mockResolvedValue({});
  tx.orderEvent.create.mockResolvedValue({});

  const created = await createPendingOrder(tx as unknown as Prisma.TransactionClient, {
    userId: null,
    guestAccessTokenHash: "guest-access-hash",
    email: "guest@example.com",
    currency: "INR",
    items: [
      {
        productId: "product-1",
        variantId: "variant-1",
        name: "Dataset product",
        variantName: "Default",
        sku: "DEMO-1",
        unitPriceMinor: 10000,
        quantity: 1,
      },
    ],
    shippingAddress: address,
    expiresAt: new Date(Date.now() + 60_000),
    paymentMethod: "cod",
    provider: "cod",
  });

  expect(tx.order.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        userId: null,
        guestAccessTokenHash: "guest-access-hash",
        email: "guest@example.com",
        status: "PAYMENT_PENDING",
        currency: "INR",
      }),
    }),
  );
  expect(tx.payment.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        orderId: "order-1",
        provider: "cod",
        status: "PENDING",
        currency: "INR",
      }),
    }),
  );
  expect(reserveInventory).toHaveBeenCalledOnce();
  expect(created).toMatchObject({
    orderId: "order-1",
    orderNumber: "SG-TEST-0001",
    totalMinor: 19700,
  });
});

it("maps the UPI payment method to the razorpay provider when no provider is passed", async () => {
  tx.order.create.mockResolvedValue({ id: "order-2", orderNumber: "SG-TEST-0002" });
  tx.orderItem.create.mockResolvedValue({ id: "item-2" });
  tx.payment.create.mockResolvedValue({});
  tx.orderEvent.create.mockResolvedValue({});

  await createPendingOrder(tx as unknown as Prisma.TransactionClient, {
    userId: "user-1",
    email: "customer@example.com",
    currency: "INR",
    items: [
      {
        productId: "product-1",
        variantId: "variant-1",
        name: "Dataset product",
        variantName: "Default",
        sku: "DEMO-1",
        unitPriceMinor: 10000,
        quantity: 1,
      },
    ],
    shippingAddress: address,
    expiresAt: new Date(Date.now() + 60_000),
    paymentMethod: "upi",
  });

  expect(tx.payment.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ provider: "razorpay", status: "PENDING" }),
    }),
  );
});

it("confirms a COD order by consuming reservations and moving it to PROCESSING", async () => {
  tx.order.updateMany.mockResolvedValue({ count: 1 });
  tx.orderEvent.create.mockResolvedValue({});

  await confirmCodOrder(tx as unknown as Prisma.TransactionClient, {
    orderId: "order-1",
    orderNumber: "SG-ORDER",
    userId: null,
    email: "guest@example.com",
  });

  expect(tx.order.updateMany).toHaveBeenCalledWith({
    where: { id: "order-1", status: "PAYMENT_PENDING" },
    data: { status: "PROCESSING" },
  });
  expect(consumeReservations).toHaveBeenCalledWith(tx, "order-1");
  expect(tx.orderEvent.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        orderId: "order-1",
        type: "order.cod_confirmed",
      }),
    }),
  );
  expect(enqueueOutbox).not.toHaveBeenCalled();
});

it("refuses to confirm a COD order that is no longer awaiting payment", async () => {
  tx.order.updateMany.mockResolvedValue({ count: 0 });

  await expect(
    confirmCodOrder(tx as unknown as Prisma.TransactionClient, {
      orderId: "order-1",
      orderNumber: "SG-ORDER",
      userId: "user-1",
      email: "customer@example.com",
    }),
  ).rejects.toThrow("Cash on Delivery");
  expect(consumeReservations).not.toHaveBeenCalled();
  expect(tx.orderEvent.create).not.toHaveBeenCalled();
});

function storedConfirmationOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    orderNumber: "SG-ORDER",
    status: "PROCESSING",
    currency: "INR",
    subtotal: new Prisma.Decimal("100.00"),
    discountTotal: new Prisma.Decimal("0.00"),
    shippingTotal: new Prisma.Decimal("79.00"),
    taxTotal: new Prisma.Decimal("18.00"),
    grandTotal: new Prisma.Decimal("197.00"),
    createdAt: new Date("2026-12-30T00:00:00.000Z"),
    paidAt: null,
    userId: null,
    guestAccessTokenHash: sha256Hex("guest-access-token"),
    email: "private@example.com",
    items: [
      {
        name: "Dataset product",
        variantName: "Default",
        quantity: 1,
        unitPrice: new Prisma.Decimal("100.00"),
        total: new Prisma.Decimal("100.00"),
      },
    ],
    payments: [{ provider: "cod", status: "PENDING" }],
    ...overrides,
  };
}

it("returns a guest confirmation summary only when the access token hash matches", async () => {
  dbMock.order.findUnique.mockResolvedValue(storedConfirmationOrder());

  const summary = await getOrderConfirmation({
    orderId: "order-1",
    access: "guest-access-token",
  });

  expect(summary).toMatchObject({
    id: "order-1",
    orderNumber: "SG-ORDER",
    status: "PROCESSING",
    totalMinor: 19700,
    subtotalMinor: 10000,
    shippingMinor: 7900,
    taxMinor: 1800,
    paymentMethod: "cod",
    paymentStatus: "PENDING",
  });
  expect(summary.items).toEqual([
    {
      name: "Dataset product",
      variantName: "Default",
      quantity: 1,
      unitPriceMinor: 10000,
      totalMinor: 10000,
    },
  ]);
  expect(summary).not.toHaveProperty("email");
  expect(JSON.stringify(summary)).not.toContain("private@example.com");

  await expect(
    getOrderConfirmation({ orderId: "order-1", access: "wrong-token" }),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    getOrderConfirmation({ orderId: "order-1", userId: "other-user" }),
  ).rejects.toMatchObject({ status: 404 });
});

it("lets a signed-in owner fetch the confirmation summary without an access token", async () => {
  dbMock.order.findUnique.mockResolvedValue(
    storedConfirmationOrder({
      userId: "user-1",
      guestAccessTokenHash: null,
      status: "PAID",
      paidAt: new Date("2026-12-30T00:01:00.000Z"),
    }),
  );

  const summary = await getOrderConfirmation({
    orderId: "order-1",
    userId: "user-1",
  });

  expect(summary.status).toBe("PAID");
  expect(summary.paidAt).toBe("2026-12-30T00:01:00.000Z");
  expect(summary).not.toHaveProperty("email");
});


it("records only a simulated zero-charge receipt and never emits a paid fulfillment event", async () => {
  tx.order.updateMany.mockResolvedValue({ count: 1 });
  tx.payment.updateMany.mockResolvedValue({ count: 1 });
  const estimate = { zone: "metro" as const, minDays: 1, maxDays: 2, etaFrom: "2027-01-02", etaTo: "2027-01-03" };
  await confirmDemoOrder(tx as unknown as Prisma.TransactionClient, { orderId: "order-1", estimate });
  expect(tx.order.updateMany).toHaveBeenCalledWith({
    where: { id: "order-1", status: "PAYMENT_PENDING", paidAt: null },
    data: { status: "DEMO_PLACED" },
  });
  expect(tx.payment.updateMany).toHaveBeenCalledWith({
    where: { orderId: "order-1", provider: "demo", status: "PENDING" },
    data: { status: "SUCCEEDED", amount: new Prisma.Decimal(0), rawPayload: { simulated: true, chargedMinor: 0 } },
  });
  expect(consumeReservations).toHaveBeenCalledWith(tx, "order-1");
  expect(tx.orderEvent.create).toHaveBeenCalledWith({ data: {
    orderId: "order-1", type: "demo.order_placed", message: expect.stringContaining("No money"),
    metadata: { simulated: true, chargedMinor: 0, ...estimate },
  } });
  expect(enqueueOutbox).not.toHaveBeenCalled();
});

it("refuses to consume inventory when the simulated receipt is missing", async () => {
  tx.order.updateMany.mockResolvedValue({ count: 1 });
  tx.payment.updateMany.mockResolvedValue({ count: 0 });
  await expect(confirmDemoOrder(tx as unknown as Prisma.TransactionClient, {
    orderId: "order-1", estimate: null,
  })).rejects.toMatchObject({ status: 409 });
  expect(consumeReservations).not.toHaveBeenCalled();
  expect(tx.orderEvent.create).not.toHaveBeenCalled();
});

it("shows a demo payment as simulated and exposes only its valid stored estimate to its owner", async () => {
  dbMock.order.findUnique.mockResolvedValue(storedConfirmationOrder({
    userId: "user-1",
    guestAccessTokenHash: null,
    status: "DEMO_PLACED",
    payments: [{ provider: "demo", status: "SUCCEEDED" }],
    events: [{ type: "demo.order_placed", metadata: {
      etaFrom: "2027-01-02", etaTo: "2027-01-03", secret: "not exposed",
    } }],
  }));
  const summary = await getOrderConfirmation({ orderId: "order-1", userId: "user-1" });
  expect(summary).toMatchObject({
    status: "DEMO_PLACED", paymentMethod: "demo", paymentStatus: "SIMULATED", paidAt: null,
    demoDeliveryWindow: { etaFrom: "2027-01-02", etaTo: "2027-01-03" },
  });
  expect(JSON.stringify(summary)).not.toContain("not exposed");
  await expect(getOrderConfirmation({ orderId: "order-1", userId: "user-2" })).rejects.toMatchObject({ status: 404 });
});


it("does not allow an old guest token to read an account-owned order", async () => {
  dbMock.order.findUnique.mockResolvedValue(storedConfirmationOrder({
    userId: "user-1", guestAccessTokenHash: sha256Hex("guest-access-token"),
  }));
  await expect(getOrderConfirmation({
    orderId: "order-1", access: "guest-access-token",
  })).rejects.toMatchObject({ status: 404 });
});

it("does not treat a demo provider receipt as a real payment", async () => {
  tx.$queryRaw.mockResolvedValue([{
    status: "PAYMENT_PENDING", orderNumber: "SG-ORDER", userId: "user-1",
    email: "fixture@example.invalid", grandTotal: new Prisma.Decimal("100.00"), currency: "INR",
  }]);
  await expect(markOrderPaid("order-1", { provider: "demo", amountMinor: 10000, currency: "INR" }))
    .resolves.toMatchObject({ applied: false, reason: "payment_mismatch" });
  expect(tx.payment.findFirst).not.toHaveBeenCalled();
  expect(consumeReservations).not.toHaveBeenCalled();
  expect(enqueueOutbox).not.toHaveBeenCalled();
});
