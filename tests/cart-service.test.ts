import { Prisma } from "@prisma/client";
import { beforeEach, expect, it, vi } from "vitest";
import { addCartItem, toCartDto } from "@/lib/services/cart-service";

const { dbMock, txMock } = vi.hoisted(() => ({
  dbMock: { $transaction: vi.fn() },
  txMock: {
    $queryRaw: vi.fn(),
    cart: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    productVariant: { findUnique: vi.fn() },
    cartItem: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => ({ db: () => dbMock }));

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.$transaction.mockImplementation(
    (callback: (transaction: typeof txMock) => unknown) => callback(txMock),
  );
  txMock.$queryRaw.mockResolvedValue([]);
  txMock.cart.findFirst.mockResolvedValue({ id: "cart-1" });
  txMock.cart.findUnique.mockResolvedValue({ id: "cart-1", status: "ACTIVE" });
  txMock.productVariant.findUnique.mockResolvedValue({
    id: "variant-1",
    productId: "product-1",
    stock: 5,
    reserved: 0,
    isActive: true,
    product: {
      status: "ACTIVE",
      currency: "INR",
      catalogSource: "DEMO",
    },
  });
});

it("rejects mixed-currency carts instead of reporting a false combined total", () => {
  const cart = {
    items: [
      { product: { currency: "INR" } },
      { product: { currency: "USD" } },
    ],
  } as unknown as Parameters<typeof toCartDto>[0];

  expect(() => toCartDto(cart)).toThrow(
    "A cart cannot contain products priced in different currencies",
  );
});

it("does not allow adding simulation catalog products to a cart", async () => {
  await expect(
    addCartItem({ userId: "user-1", guestToken: null }, "variant-1", 1),
  ).rejects.toThrow("not available for purchase until supplier data is verified");
  expect(txMock.cartItem.create).not.toHaveBeenCalled();
});

it("marks simulation listings as not purchasable in cart responses", () => {
  const cart = {
    id: "cart-1",
    items: [
      {
        id: "item-1",
        productId: "product-1",
        variantId: "variant-1",
        quantity: 1,
        product: {
          id: "product-1",
          name: "Synthetic demo product",
          slug: "synthetic-demo",
          status: "ACTIVE",
          currency: "INR",
          catalogSource: "DEMO",
          images: [],
        },
        variant: {
          id: "variant-1",
          name: "Default",
          price: new Prisma.Decimal("100.00"),
          compareAtPrice: null,
          stock: 5,
          reserved: 0,
          isActive: true,
        },
      },
    ],
  } as unknown as Parameters<typeof toCartDto>[0];

  expect(toCartDto(cart).items[0]?.purchasable).toBe(false);
});
