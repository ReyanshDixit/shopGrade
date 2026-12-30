import { Prisma, type CatalogSource } from "@prisma/client";
import { db } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { conflict, notFound } from "@/lib/errors";
import {
  isPurchasableSource,
  LISTING_NOT_PURCHASABLE_MESSAGE,
} from "@/lib/catalog/source";
import {
  calculateTotals,
  decimalToMinor,
  FREE_SHIPPING_THRESHOLD_MINOR,
  MAX_QTY_PER_ITEM,
} from "@/lib/money";

export interface CartIdentity {
  userId: string | null;
  guestToken: string | null;
}

export interface CartItemDto {
  id: string;
  variantId: string;
  productId: string;
  slug: string;
  name: string;
  variantName: string;
  image: string | null;
  imageAlt: string;
  catalogSource: CatalogSource;
  unitPriceMinor: number;
  compareAtPriceMinor: number | null;
  quantity: number;
  available: number;
  maxQuantity: number;
  lineTotalMinor: number;
  purchasable: boolean;
}

export interface CartDto {
  id: string | null;
  items: CartItemDto[];
  itemCount: number;
  currency: string;
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  freeShippingRemainingMinor: number;
  freeShippingThresholdMinor: number;
}

const cartInclude = {
  items: {
    orderBy: { createdAt: "asc" },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          currency: true,
          catalogSource: true,
          images: {
            orderBy: { position: "asc" },
            take: 1,
            select: { url: true, alt: true },
          },
        },
      },
      variant: {
        select: {
          id: true,
          name: true,
          price: true,
          compareAtPrice: true,
          stock: true,
          reserved: true,
          isActive: true,
        },
      },
    },
  },
} satisfies Prisma.CartInclude;

type CartWithItems = Prisma.CartGetPayload<{ include: typeof cartInclude }>;

export function hashGuestToken(token: string): string {
  return sha256Hex(`cart:${token}`);
}

function emptyCartDto(): CartDto {
  return {
    id: null,
    items: [],
    itemCount: 0,
    currency: "INR",
    subtotalMinor: 0,
    discountMinor: 0,
    shippingMinor: 0,
    taxMinor: 0,
    totalMinor: 0,
    freeShippingRemainingMinor: FREE_SHIPPING_THRESHOLD_MINOR,
    freeShippingThresholdMinor: FREE_SHIPPING_THRESHOLD_MINOR,
  };
}

export function toCartDto(cart: CartWithItems): CartDto {
  const currencies = new Set(cart.items.map((item) => item.product.currency));
  if (currencies.size > 1) {
    throw conflict("A cart cannot contain products priced in different currencies");
  }

  const items: CartItemDto[] = cart.items.map((item) => {
    const available =
      item.variant.isActive && item.product.status === "ACTIVE"
        ? Math.max(0, item.variant.stock - item.variant.reserved)
        : 0;
    const unitPriceMinor = decimalToMinor(item.variant.price);
    const compareAtMinor = item.variant.compareAtPrice
      ? decimalToMinor(item.variant.compareAtPrice)
      : null;
    const image = item.product.images[0];
    return {
      id: item.id,
      variantId: item.variantId,
      productId: item.productId,
      slug: item.product.slug,
      name: item.product.name,
      variantName: item.variant.name,
      image: image?.url ?? null,
      imageAlt: image?.alt ?? item.product.name,
      catalogSource: item.product.catalogSource,
      unitPriceMinor,
      compareAtPriceMinor:
        compareAtMinor && compareAtMinor > unitPriceMinor ? compareAtMinor : null,
      quantity: item.quantity,
      available,
      maxQuantity: Math.min(MAX_QTY_PER_ITEM, available),
      lineTotalMinor: unitPriceMinor * item.quantity,
      purchasable: available > 0 && isPurchasableSource(item.product.catalogSource),
    };
  });

  const totals = calculateTotals(
    items.map((item) => ({
      unitPriceMinor: item.unitPriceMinor,
      quantity: item.quantity,
    })),
  );
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  return {
    id: cart.id,
    items,
    itemCount,
    currency: cart.items[0]?.product.currency ?? "INR",
    subtotalMinor: totals.subtotalMinor,
    discountMinor: totals.discountMinor,
    shippingMinor: totals.shippingMinor,
    taxMinor: totals.taxMinor,
    totalMinor: totals.totalMinor,
    freeShippingRemainingMinor: Math.max(
      0,
      FREE_SHIPPING_THRESHOLD_MINOR - (totals.subtotalMinor - totals.discountMinor),
    ),
    freeShippingThresholdMinor: FREE_SHIPPING_THRESHOLD_MINOR,
  };
}

async function findActiveCart(
  client: Prisma.TransactionClient,
  identity: CartIdentity,
): Promise<{ id: string } | null> {
  if (identity.userId) {
    return client.cart.findFirst({
      where: { userId: identity.userId, status: "ACTIVE" },
      orderBy: { updatedAt: "desc" },
      select: { id: true },
    });
  }
  if (identity.guestToken) {
    return client.cart.findFirst({
      where: { guestTokenHash: hashGuestToken(identity.guestToken), status: "ACTIVE" },
      select: { id: true },
    });
  }
  return null;
}

export async function getOrCreateCartId(identity: CartIdentity): Promise<string> {
  if (!identity.userId && !identity.guestToken) {
    throw conflict("A cart session is required");
  }
  const lockKey = identity.userId
    ? `cart:user:${identity.userId}`
    : `cart:guest:${hashGuestToken(identity.guestToken ?? "")}`;

  return db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS lock`;
    const existing = await findActiveCart(tx, identity);
    if (existing) return existing.id;
    const cart = await tx.cart.create({
      data: identity.userId
        ? { userId: identity.userId, status: "ACTIVE" }
        : {
            guestTokenHash: hashGuestToken(identity.guestToken ?? ""),
            status: "ACTIVE",
          },
      select: { id: true },
    });
    return cart.id;
  });
}

export async function getCartDto(identity: CartIdentity): Promise<CartDto> {
  const existing = await findActiveCart(db(), identity);
  if (!existing) return emptyCartDto();
  const cart = await db().cart.findUnique({
    where: { id: existing.id },
    include: cartInclude,
  });
  return cart ? toCartDto(cart) : emptyCartDto();
}

async function readCartDto(cartId: string): Promise<CartDto> {
  const cart = await db().cart.findUnique({
    where: { id: cartId },
    include: cartInclude,
  });
  return cart ? toCartDto(cart) : emptyCartDto();
}

export async function addCartItem(
  identity: CartIdentity,
  variantId: string,
  quantity: number,
): Promise<CartDto> {
  const cartId = await getOrCreateCartId(identity);
  const resultCartId = await db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Cart" WHERE id = ${cartId} FOR UPDATE`;
    const cart = await tx.cart.findUnique({
      where: { id: cartId },
      select: { id: true, status: true },
    });
    if (!cart || cart.status !== "ACTIVE") {
      throw conflict("Cart is no longer active");
    }
    const variant = await tx.productVariant.findUnique({
      where: { id: variantId },
      select: {
        id: true,
        productId: true,
        stock: true,
        reserved: true,
        isActive: true,
        product: { select: { status: true, currency: true, catalogSource: true } },
      },
    });
    if (!variant || !variant.isActive || variant.product.status !== "ACTIVE") {
      throw notFound("Product variant is not available");
    }
    if (!isPurchasableSource(variant.product.catalogSource)) {
      throw conflict(LISTING_NOT_PURCHASABLE_MESSAGE);
    }
    const available = Math.max(0, variant.stock - variant.reserved);
    if (available <= 0) {
      throw conflict("This item is out of stock", { available: 0 });
    }
    const differentCurrencyItem = await tx.cartItem.findFirst({
      where: {
        cartId,
        product: { is: { currency: { not: variant.product.currency } } },
      },
      select: { id: true },
    });
    if (differentCurrencyItem) {
      throw conflict("A cart cannot contain products priced in different currencies");
    }
    const existing = await tx.cartItem.findUnique({
      where: { cartId_variantId: { cartId, variantId } },
      select: { id: true, quantity: true },
    });
    const nextQuantity = (existing?.quantity ?? 0) + quantity;
    if (nextQuantity > MAX_QTY_PER_ITEM) {
      throw conflict(`You can add at most ${MAX_QTY_PER_ITEM} units of an item`, {
        maxQuantity: MAX_QTY_PER_ITEM,
      });
    }
    if (nextQuantity > available) {
      throw conflict("Requested quantity exceeds available stock", {
        available,
      });
    }
    if (existing) {
      await tx.cartItem.update({
        where: { id: existing.id },
        data: { quantity: nextQuantity },
      });
    } else {
      await tx.cartItem.create({
        data: {
          cartId,
          productId: variant.productId,
          variantId,
          quantity: nextQuantity,
        },
      });
    }
    await tx.cart.update({ where: { id: cartId }, data: { updatedAt: new Date() } });
    return cartId;
  });
  return readCartDto(resultCartId);
}

export async function updateCartItem(
  identity: CartIdentity,
  itemId: string,
  quantity: number,
): Promise<CartDto> {
  const existingCart = await findActiveCart(db(), identity);
  if (!existingCart) throw notFound("Cart item not found");
  const cartId = existingCart.id;

  await db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Cart" WHERE id = ${cartId} FOR UPDATE`;
    const item = await tx.cartItem.findFirst({
      where: { id: itemId, cartId },
      select: {
        id: true,
        variantId: true,
        variant: {
          select: {
            stock: true,
            reserved: true,
            isActive: true,
            product: { select: { status: true } },
          },
        },
      },
    });
    if (!item) throw notFound("Cart item not found");
    if (quantity === 0) {
      await tx.cartItem.delete({ where: { id: item.id } });
    } else {
      const available =
        item.variant.isActive && item.variant.product.status === "ACTIVE"
          ? Math.max(0, item.variant.stock - item.variant.reserved)
          : 0;
      if (quantity > available) {
        throw conflict("Requested quantity exceeds available stock", {
          available,
        });
      }
      await tx.cartItem.update({ where: { id: item.id }, data: { quantity } });
    }
    await tx.cart.update({ where: { id: cartId }, data: { updatedAt: new Date() } });
  });

  return readCartDto(cartId);
}

export async function removeCartItem(
  identity: CartIdentity,
  itemId: string,
): Promise<CartDto> {
  const existingCart = await findActiveCart(db(), identity);
  if (!existingCart) throw notFound("Cart item not found");
  await db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Cart" WHERE id = ${existingCart.id} FOR UPDATE`;
    const deleted = await tx.cartItem.deleteMany({
      where: { id: itemId, cartId: existingCart.id },
    });
    if (deleted.count === 0) throw notFound("Cart item not found");
    await tx.cart.update({
      where: { id: existingCart.id },
      data: { updatedAt: new Date() },
    });
  });
  return readCartDto(existingCart.id);
}

export async function mergeGuestCart(
  userId: string,
  guestToken: string | null,
): Promise<{ merged: boolean; cartId: string | null }> {
  if (!guestToken) return { merged: false, cartId: null };
  const guestHash = hashGuestToken(guestToken);
  const lockKey = `cart:user:${userId}`;

  return db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS lock`;
    const guestCart = await tx.cart.findFirst({
      where: { guestTokenHash: guestHash, status: "ACTIVE" },
      include: {
        items: {
          include: {
            variant: {
              select: {
                stock: true,
                reserved: true,
                isActive: true,
                product: { select: { status: true } },
              },
            },
          },
        },
      },
    });
    if (!guestCart) return { merged: false, cartId: null };

    if (guestCart.items.length === 0) {
      await tx.cart.update({
        where: { id: guestCart.id },
        data: { status: "ABANDONED", guestTokenHash: null },
      });
      return { merged: false, cartId: null };
    }

    const userCart = await tx.cart.findFirst({
      where: { userId, status: "ACTIVE" },
      orderBy: { updatedAt: "desc" },
      select: { id: true },
    });

    if (!userCart) {
      await tx.cart.update({
        where: { id: guestCart.id },
        data: { userId, guestTokenHash: null, expiresAt: null },
      });
      return { merged: true, cartId: guestCart.id };
    }

    for (const guestItem of guestCart.items) {
      const available =
        guestItem.variant.isActive && guestItem.variant.product.status === "ACTIVE"
          ? Math.max(0, guestItem.variant.stock - guestItem.variant.reserved)
          : 0;
      if (available <= 0) continue;
      const existing = await tx.cartItem.findUnique({
        where: { cartId_variantId: { cartId: userCart.id, variantId: guestItem.variantId } },
        select: { id: true, quantity: true },
      });
      const desired = (existing?.quantity ?? 0) + guestItem.quantity;
      const nextQuantity = Math.min(desired, available, MAX_QTY_PER_ITEM);
      if (existing) {
        await tx.cartItem.update({
          where: { id: existing.id },
          data: { quantity: nextQuantity },
        });
      } else {
        await tx.cartItem.create({
          data: {
            cartId: userCart.id,
            productId: guestItem.productId,
            variantId: guestItem.variantId,
            quantity: nextQuantity,
          },
        });
      }
    }

    await tx.cartItem.deleteMany({ where: { cartId: guestCart.id } });
    await tx.cart.update({
      where: { id: guestCart.id },
      data: { status: "MERGED", guestTokenHash: null },
    });
    await tx.cart.update({
      where: { id: userCart.id },
      data: { updatedAt: new Date() },
    });
    return { merged: true, cartId: userCart.id };
  });
}
