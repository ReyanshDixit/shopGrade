import { beforeEach, expect, it, vi } from "vitest";
import { checkout } from "@/lib/services/checkout-service";
import { checkoutSchema } from "@/lib/validation/schemas";

const { dbMock, txMock, createPendingOrder, createStripeCheckoutSession } = vi.hoisted(() => ({
  dbMock: {
    $transaction: vi.fn(),
    cart: { findFirst: vi.fn() },
    idempotencyKey: { create: vi.fn(), updateMany: vi.fn() },
  },
  txMock: {
    $queryRaw: vi.fn(),
    cart: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    payment: { updateMany: vi.fn() },
    idempotencyKey: { update: vi.fn() },
  },
  createPendingOrder: vi.fn(),
  createStripeCheckoutSession: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: () => dbMock }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    LOG_LEVEL: "info",
    RESERVATION_TTL_MINUTES: 15,
    APP_URL: "http://localhost:3000",
  }),
  isStripeConfigured: () => true,
}));
vi.mock("@/lib/payments/stripe", () => ({
  createStripeCheckoutSession,
}));
vi.mock("@/lib/services/order-service", () => ({
  createPendingOrder,
}));
vi.mock("@/lib/services/inventory-service", () => ({
  cancelUnpaidOrder: vi.fn(),
}));

function freshCart(source: "DEMO" | "UNVERIFIED" | "SUPPLIER") {
  return {
    items: [
      {
        productId: "product-1",
        variantId: "variant-1",
        quantity: 1,
        product: {
          id: "product-1",
          name: "Dataset product",
          status: "ACTIVE",
          currency: "INR",
          catalogSource: source,
        },
        variant: {
          id: "variant-1",
          name: "Default",
          sku: "DEMO-1",
          price: "100.00",
          stock: 5,
          reserved: 0,
          isActive: true,
        },
      },
    ],
  };
}

const payload = checkoutSchema.parse({
  shippingAddress: {
    fullName: "Test Customer",
    phone: "9876543210",
    line1: "123 Sample Road",
    city: "Pune",
    state: "Maharashtra",
    postalCode: "411001",
    country: "IN",
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.$transaction.mockImplementation(
    (callback: (transaction: typeof txMock) => unknown) => callback(txMock),
  );
  dbMock.cart.findFirst.mockResolvedValue({ id: "cart-1", items: [{}] });
  dbMock.idempotencyKey.create.mockResolvedValue({});
  dbMock.idempotencyKey.updateMany.mockResolvedValue({ count: 1 });
  txMock.$queryRaw.mockResolvedValue([{ status: "ACTIVE", userId: "user-1" }]);
  txMock.cart.findUnique.mockResolvedValue(freshCart("DEMO"));
  txMock.cart.update.mockResolvedValue({});
  txMock.payment.updateMany.mockResolvedValue({ count: 1 });
  txMock.idempotencyKey.update.mockResolvedValue({});
  createPendingOrder.mockResolvedValue({
    orderId: "order-1",
    orderNumber: "SG-261230-0001",
    subtotalMinor: 10000,
    shippingMinor: 7900,
    taxMinor: 1800,
    totalMinor: 19700,
  });
  createStripeCheckoutSession.mockResolvedValue({
    id: "cs_test_1",
    url: "https://checkout.stripe.com/c/pay/cs_test_1",
  });
});

it("starts checkout for demo catalog listings", async () => {
  const result = await checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "test-key-123",
    payload,
  });

  expect(createPendingOrder).toHaveBeenCalledOnce();
  expect(createStripeCheckoutSession).toHaveBeenCalledOnce();
  expect(txMock.cart.update).toHaveBeenCalledWith({
    where: { id: "cart-1" },
    data: { status: "CONVERTED" },
  });
  expect(result).toEqual({
    orderId: "order-1",
    orderNumber: "SG-261230-0001",
    checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_1",
    totalMinor: 19700,
    currency: "INR",
  });
});

it("rejects checkout for unverified listings even if already present in the cart", async () => {
  txMock.cart.findUnique.mockResolvedValue(freshCart("UNVERIFIED"));

  await expect(
    checkout({
      user: { id: "user-1", email: "customer@example.com" },
      idempotencyKey: "test-key-123",
      payload,
    }),
  ).rejects.toThrow("not available for purchase until its catalog source is verified");
  expect(createPendingOrder).not.toHaveBeenCalled();
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
});
