import { beforeEach, expect, it, vi } from "vitest";
import { checkout } from "@/lib/services/checkout-service";
import { checkoutSchema } from "@/lib/validation/schemas";

const { dbMock, txMock, createPendingOrder } = vi.hoisted(() => ({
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
  },
  createPendingOrder: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: () => dbMock }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ LOG_LEVEL: "info", RESERVATION_TTL_MINUTES: 15 }),
  isStripeConfigured: () => true,
}));
vi.mock("@/lib/payments/stripe", () => ({
  createStripeCheckoutSession: vi.fn(),
}));
vi.mock("@/lib/services/order-service", () => ({
  createPendingOrder,
}));
vi.mock("@/lib/services/inventory-service", () => ({
  cancelUnpaidOrder: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.$transaction.mockImplementation(
    (callback: (transaction: typeof txMock) => unknown) => callback(txMock),
  );
  dbMock.cart.findFirst.mockResolvedValue({ id: "cart-1", items: [{}] });
  dbMock.idempotencyKey.create.mockResolvedValue({});
  dbMock.idempotencyKey.updateMany.mockResolvedValue({ count: 1 });
  txMock.$queryRaw.mockResolvedValue([{ status: "ACTIVE", userId: "user-1" }]);
  txMock.cart.findUnique.mockResolvedValue({
    items: [
      {
        productId: "product-1",
        variantId: "variant-1",
        quantity: 1,
        product: {
          id: "product-1",
          name: "Synthetic demo product",
          status: "ACTIVE",
          currency: "INR",
          catalogSource: "DEMO",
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
  });
});

it("rejects checkout for simulation listings even if already present in the cart", async () => {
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

  await expect(
    checkout({
      user: { id: "user-1", email: "customer@example.com" },
      idempotencyKey: "test-key-123",
      payload,
    }),
  ).rejects.toThrow("not available for purchase until supplier data is verified");
  expect(createPendingOrder).not.toHaveBeenCalled();
});
