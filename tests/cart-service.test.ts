import { Prisma } from "@prisma/client";
import { beforeEach, expect, it, vi } from "vitest";
import {
  LISTING_NOT_PURCHASABLE_MESSAGE,
} from "@/lib/catalog/source";
import { addCartItem, toCartDto } from "@/lib/services/cart-service";

const { dbMock, txMock } = vi.hoisted(() => ({
  dbMock: { $transaction: vi.fn(), cart: { findUnique: vi.fn() } },
  txMock: {
    $queryRaw: vi.fn(),
    cart: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    productVariant: { findUnique: vi.fn() },
    cartItem: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("@/lib/db", () => ({ db: () => dbMock }));

function cartWith(source: "DEMO" | "UNVERIFIED" | "SUPPLIER", quantity = 1) {
  return {
    id: "cart-1",
    items: [
      {
        id: "item-1",
        productId: "product-1",
        variantId: "variant-1",
        quantity,
        product: {
          id: "product-1",
          name: "Dataset product",
          slug: "dataset-product",
          status: "ACTIVE",
          currency: "INR",
          catalogSource: source,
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
}

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.$transaction.mockImplementation(
    (callback: (transaction: typeof txMock) => unknown) => callback(txMock),
  );
  dbMock.cart.findUnique.mockResolvedValue(cartWith("DEMO"));
  txMock.$queryRaw.mockResolvedValue([]);
  txMock.cart.findFirst.mockResolvedValue({ id: "cart-1" });
  txMock.cart.findUnique.mockResolvedValue({ id: "cart-1", status: "ACTIVE" });
  txMock.cart.update.mockResolvedValue({});
  txMock.cartItem.findFirst.mockResolvedValue(null);
  txMock.cartItem.findUnique.mockResolvedValue(null);
  txMock.cartItem.create.mockResolvedValue({});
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

it("allows adding demo catalog products to a cart", async () => {
  const cart = await addCartItem({ userId: "user-1", guestToken: null }, "variant-1", 1);

  expect(txMock.cartItem.create).toHaveBeenCalledWith({
    data: {
      cartId: "cart-1",
      productId: "product-1",
      variantId: "variant-1",
      quantity: 1,
    },
  });
  expect(cart.itemCount).toBe(1);
  expect(cart.items[0]?.purchasable).toBe(true);
});

it("rejects unverified listings until their catalog source is verified", async () => {
  txMock.productVariant.findUnique.mockResolvedValue({
    id: "variant-1",
    productId: "product-1",
    stock: 5,
    reserved: 0,
    isActive: true,
    product: {
      status: "ACTIVE",
      currency: "INR",
      catalogSource: "UNVERIFIED",
    },
  });

  await expect(
    addCartItem({ userId: "user-1", guestToken: null }, "variant-1", 1),
  ).rejects.toThrow(LISTING_NOT_PURCHASABLE_MESSAGE);
  expect(txMock.cartItem.create).not.toHaveBeenCalled();
});

it("marks demo and supplier listings purchasable while unverified stays blocked", () => {
  expect(toCartDto(cartWith("DEMO")).items[0]?.purchasable).toBe(true);
  expect(toCartDto(cartWith("SUPPLIER")).items[0]?.purchasable).toBe(true);
  expect(toCartDto(cartWith("UNVERIFIED")).items[0]?.purchasable).toBe(false);
});
