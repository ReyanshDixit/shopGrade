import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  generateOpaqueToken,
  sha256Hex,
  stableRequestHash,
} from "@/lib/crypto";
import {
  ApiError,
  badRequest,
  conflict,
  serviceUnavailable,
  unprocessable,
} from "@/lib/errors";
import {
  getEnv,
  isRazorpayConfigured,
  isStripeConfigured,
} from "@/lib/env";
import { decimalToMinor } from "@/lib/money";
import {
  isPurchasableSource,
  LISTING_NOT_PURCHASABLE_MESSAGE,
} from "@/lib/catalog/source";
import { logger } from "@/lib/logger";
import { metrics } from "@/lib/metrics";
import { createStripeCheckoutSession } from "@/lib/payments/stripe";
import { createRazorpayPaymentLink } from "@/lib/payments/razorpay";
import {
  confirmCodOrder,
  createPendingOrder,
  type NewOrderItem,
} from "@/lib/services/order-service";
import { cancelUnpaidOrder } from "@/lib/services/inventory-service";
import {
  hashGuestToken,
  type CartIdentity,
} from "@/lib/services/cart-service";
import type { CheckoutInput, PaymentMethod } from "@/lib/validation/schemas";

export interface CheckoutResult {
  orderId: string;
  orderNumber: string;
  checkoutUrl: string;
  totalMinor: number;
  currency: string;
  paymentMethod: PaymentMethod;
  requiresPayment: boolean;
  guestAccessToken?: string;
  message?: string;
}

const PAYMENT_PROVIDERS: Record<PaymentMethod, string> = {
  card: "stripe",
  upi: "razorpay",
  cod: "cod",
};

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export function buildConfirmationPath(
  orderId: string,
  guestAccessToken?: string | null,
): string {
  const params = new URLSearchParams({ order: orderId });
  if (guestAccessToken) params.set("access", guestAccessToken);
  return `/checkout/confirmation?${params.toString()}`;
}

export function buildAccountOrderPath(orderId: string): string {
  return `/account?order=${encodeURIComponent(orderId)}`;
}

function absoluteAppUrl(appUrl: string, path: string): string {
  return `${appUrl.replace(/\/+$/, "")}${path}`;
}

function toJsonObject(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function assertPaymentMethodAvailable(method: PaymentMethod): void {
  if (method === "card" && !isStripeConfigured()) {
    throw serviceUnavailable("Payments are not configured on this deployment");
  }
  if (method === "upi" && !isRazorpayConfigured()) {
    throw serviceUnavailable("UPI payments are not configured on this deployment");
  }
  if (method === "cod" && getEnv().PAYMENTS_COD_ENABLED === false) {
    throw serviceUnavailable("Cash on Delivery is not available on this deployment");
  }
}

function assertIdempotencyKey(key: string | null): string {
  if (!key || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    throw badRequest(
      "A valid Idempotency-Key header (8-128 alphanumeric characters) is required",
    );
  }
  return key;
}

async function claimIdempotency(
  userId: string,
  key: string,
  requestHash: string,
): Promise<{ claimed: true } | { claimed: false; replay: CheckoutResult }> {
  try {
    await db().idempotencyKey.create({
      data: {
        scope: "checkout",
        key,
        userId,
        requestHash,
        status: "IN_PROGRESS",
        expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
      },
    });
    return { claimed: true };
  } catch (error) {
    const isUnique =
      error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
    if (!isUnique) throw error;
  }

  const existing = await db().idempotencyKey.findUnique({
    where: { scope_key: { scope: "checkout", key } },
  });
  if (!existing || existing.userId !== userId) {
    throw conflict("This idempotency key is already in use");
  }
  if (existing.requestHash !== requestHash) {
    throw conflict("This idempotency key was already used with a different request");
  }
  if (existing.status === "FAILED") {
    const reclaimed = await db().idempotencyKey.updateMany({
      where: { id: existing.id, status: "FAILED" },
      data: { status: "IN_PROGRESS" },
    });
    if (reclaimed.count === 1) return { claimed: true };
    throw conflict("A checkout with this idempotency key is already in progress", {
      retryAfterSeconds: 2,
    });
  }
  if (existing.status === "COMPLETED" && existing.responseBody) {
    return { claimed: false, replay: existing.responseBody as unknown as CheckoutResult };
  }
  throw conflict("A checkout with this idempotency key is already in progress", {
    retryAfterSeconds: 2,
  });
}

async function markIdempotencyFailed(key: string, error: unknown): Promise<void> {
  try {
    await db().idempotencyKey.updateMany({
      where: { scope: "checkout", key, status: "IN_PROGRESS" },
      data: {
        status: "FAILED",
        responseBody: {
          error: error instanceof Error ? error.message : "Checkout failed",
        },
      },
    });
  } catch (updateError) {
    logger.warn(
      {
        err: updateError instanceof Error ? updateError.message : String(updateError),
      },
      "failed to mark idempotency key as failed",
    );
  }
}

interface CheckoutOrder {
  orderId: string;
  orderNumber: string;
  totalMinor: number;
  currency: string;
  shippingMinor: number;
  taxMinor: number;
  lines: {
    name: string;
    unitAmountMinor: number;
    quantity: number;
    productId: string;
    variantId: string;
  }[];
  codResult?: CheckoutResult;
}

export async function checkout(input: {
  user?: { id: string; email: string } | null;
  identity?: CartIdentity;
  idempotencyKey: string | null;
  payload: CheckoutInput;
}): Promise<CheckoutResult> {
  const { payload } = input;
  const paymentMethod: PaymentMethod = payload.paymentMethod ?? "card";
  assertPaymentMethodAvailable(paymentMethod);

  const env = getEnv();
  const key = assertIdempotencyKey(input.idempotencyKey);
  const user = input.user ?? null;
  const identity: CartIdentity = input.identity ?? {
    userId: user?.id ?? null,
    guestToken: null,
  };
  const ownerUserId = user?.id ?? identity.userId ?? null;
  const isGuest = ownerUserId === null;
  const guestCartToken = isGuest ? identity.guestToken : null;
  if (isGuest && !guestCartToken) {
    throw badRequest("A cart session is required for guest checkout");
  }

  const email = (payload.email ?? user?.email ?? "").trim();
  if (!email) {
    if (isGuest) {
      throw unprocessable("Email is required for guest checkout", [
        { path: "email", message: "Email is required for guest checkout" },
      ]);
    }
    throw unprocessable("Email is required for checkout");
  }

  const guestCartTokenHash = guestCartToken ? hashGuestToken(guestCartToken) : null;
  const idempotencyOwnerId =
    ownerUserId ?? `guest:${sha256Hex(guestCartToken ?? "")}`;

  const requestHash = stableRequestHash({
    userId: idempotencyOwnerId,
    shippingAddress: payload.shippingAddress,
    billingAddress: payload.billingAddress ?? null,
    email: payload.email ?? null,
    notes: payload.notes ?? "",
    paymentMethod,
  });

  const claim = await claimIdempotency(idempotencyOwnerId, key, requestHash);
  if (!claim.claimed) return claim.replay;

  const guestAccessToken = isGuest ? generateOpaqueToken(32) : null;
  const guestAccessTokenHash = guestAccessToken ? sha256Hex(guestAccessToken) : null;

  let orderId: string | null = null;
  let orderFinalized = false;
  try {
    const cart = await db().cart.findFirst({
      where: ownerUserId
        ? { userId: ownerUserId, status: "ACTIVE" }
        : { guestTokenHash: guestCartTokenHash ?? "", status: "ACTIVE" },
      orderBy: { updatedAt: "desc" },
      include: {
        items: {
          orderBy: { createdAt: "asc" },
          include: {
            product: { select: { currency: true } },
            variant: { select: { id: true } },
          },
        },
      },
    });
    if (!cart || cart.items.length === 0) {
      throw badRequest("Your cart is empty");
    }
    const expiresAt = new Date(
      Date.now() + env.RESERVATION_TTL_MINUTES * 60 * 1000,
    );

    const placed = await db().$transaction(async (tx): Promise<CheckoutOrder> => {
      const locked = await tx.$queryRaw<
        { status: string; userId: string | null; guestTokenHash: string | null }[]
      >`
        SELECT "status"::text AS "status", "userId", "guestTokenHash" FROM "Cart" WHERE "id" = ${cart.id} FOR UPDATE
      `;
      const cartRow = locked[0];
      const ownsCart = ownerUserId
        ? Boolean(cartRow && cartRow.userId === ownerUserId)
        : Boolean(
            cartRow &&
              cartRow.userId === null &&
              guestCartTokenHash &&
              cartRow.guestTokenHash === guestCartTokenHash,
          );
      if (!cartRow || cartRow.status !== "ACTIVE" || !ownsCart) {
        throw conflict("This cart has already been checked out or modified");
      }
      const freshCart = await tx.cart.findUnique({
        where: { id: cart.id },
        include: {
          items: {
            orderBy: { createdAt: "asc" },
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  status: true,
                  currency: true,
                  catalogSource: true,
                },
              },
              variant: {
                select: {
                  id: true,
                  name: true,
                  sku: true,
                  price: true,
                  stock: true,
                  reserved: true,
                  isActive: true,
                },
              },
            },
          },
        },
      });
      if (!freshCart || freshCart.items.length === 0) {
        throw badRequest("Your cart is empty");
      }
      const orderItems: NewOrderItem[] = [];
      const currencies = new Set<string>();
      for (const item of freshCart.items) {
        if (!item.variant.isActive || item.product.status !== "ACTIVE") {
          throw conflict(`"${item.product.name}" is no longer available`);
        }
        if (!isPurchasableSource(item.product.catalogSource)) {
          throw conflict(
            `"${item.product.name}" is not available for purchase: ${LISTING_NOT_PURCHASABLE_MESSAGE}`,
          );
        }
        const available = item.variant.stock - item.variant.reserved;
        if (item.quantity > available) {
          throw conflict(`Only ${Math.max(0, available)} units of "${item.product.name}" are available`, {
            variantId: item.variantId,
            available: Math.max(0, available),
          });
        }
        currencies.add(item.product.currency);
        orderItems.push({
          productId: item.productId,
          variantId: item.variantId,
          name: item.product.name,
          variantName: item.variant.name,
          sku: item.variant.sku,
          unitPriceMinor: decimalToMinor(item.variant.price),
          quantity: item.quantity,
        });
      }
      if (currencies.size !== 1) {
        throw conflict("All items in an order must use the same currency");
      }
      const currency = [...currencies][0] ?? "INR";
      const createdOrder = await createPendingOrder(tx, {
        userId: ownerUserId,
        guestAccessTokenHash: guestAccessTokenHash ?? undefined,
        email,
        currency,
        items: orderItems,
        shippingAddress: payload.shippingAddress,
        billingAddress: payload.billingAddress,
        notes: payload.notes || undefined,
        expiresAt,
        paymentMethod,
        provider: PAYMENT_PROVIDERS[paymentMethod],
      });
      await tx.cart.update({
        where: { id: cart.id },
        data: { status: "CONVERTED" },
      });

      const lines = orderItems.map((item) => ({
        name:
          item.variantName && item.variantName !== "Default"
            ? `${item.name} - ${item.variantName}`
            : item.name,
        unitAmountMinor: item.unitPriceMinor,
        quantity: item.quantity,
        productId: item.productId,
        variantId: item.variantId,
      }));

      let codResult: CheckoutResult | undefined;
      if (paymentMethod === "cod") {
        await confirmCodOrder(tx, {
          orderId: createdOrder.orderId,
          orderNumber: createdOrder.orderNumber,
          userId: ownerUserId,
          email,
        });
        codResult = {
          orderId: createdOrder.orderId,
          orderNumber: createdOrder.orderNumber,
          checkoutUrl: ownerUserId
            ? buildAccountOrderPath(createdOrder.orderId)
            : buildConfirmationPath(createdOrder.orderId, guestAccessToken),
          totalMinor: createdOrder.totalMinor,
          currency,
          paymentMethod: "cod",
          requiresPayment: false,
          ...(guestAccessToken ? { guestAccessToken } : {}),
          message: "Pay in cash when your order arrives.",
        };
        await tx.idempotencyKey.update({
          where: { scope_key: { scope: "checkout", key } },
          data: {
            status: "COMPLETED",
            responseCode: 201,
            resourceId: createdOrder.orderId,
            responseBody: toJsonObject(codResult),
          },
        });
      }

      return {
        orderId: createdOrder.orderId,
        orderNumber: createdOrder.orderNumber,
        totalMinor: createdOrder.totalMinor,
        currency,
        shippingMinor: createdOrder.shippingMinor,
        taxMinor: createdOrder.taxMinor,
        lines,
        codResult,
      };
    });

    orderId = placed.orderId;
    if (paymentMethod === "cod") {
      orderFinalized = true;
      if (!placed.codResult) {
        throw new Error("Cash on Delivery checkout completed without a result");
      }
      metrics.ordersCreated.inc({ status: "created" });
      return placed.codResult;
    }

    let result: CheckoutResult;
    if (paymentMethod === "card") {
      const successPath = isGuest
        ? buildConfirmationPath(placed.orderId, guestAccessToken)
        : buildAccountOrderPath(placed.orderId);
      const session = await createStripeCheckoutSession({
        orderId: placed.orderId,
        orderNumber: placed.orderNumber,
        userId: ownerUserId,
        email,
        currency: placed.currency,
        lines: placed.lines,
        shippingMinor: placed.shippingMinor,
        taxMinor: placed.taxMinor,
        expiresAt: new Date(Math.max(expiresAt.getTime(), Date.now() + 31 * 60 * 1000)),
        successUrl: absoluteAppUrl(env.APP_URL, successPath),
        cancelUrl: absoluteAppUrl(env.APP_URL, "/cart?checkout=cancelled"),
      });
      result = {
        orderId: placed.orderId,
        orderNumber: placed.orderNumber,
        checkoutUrl: session.url,
        totalMinor: placed.totalMinor,
        currency: placed.currency,
        paymentMethod: "card",
        requiresPayment: true,
        ...(guestAccessToken ? { guestAccessToken } : {}),
      };
      await db().$transaction(async (tx) => {
        await tx.payment.updateMany({
          where: { orderId: placed.orderId, provider: "stripe" },
          data: { providerSessionId: session.id, status: "PROCESSING" },
        });
        await tx.idempotencyKey.update({
          where: { scope_key: { scope: "checkout", key } },
          data: {
            status: "COMPLETED",
            responseCode: 201,
            resourceId: placed.orderId,
            responseBody: toJsonObject(result),
          },
        });
      });
      orderFinalized = true;
    } else {
      const callbackPath = isGuest
        ? buildConfirmationPath(placed.orderId, guestAccessToken)
        : buildConfirmationPath(placed.orderId);
      const link = await createRazorpayPaymentLink({
        orderId: placed.orderId,
        orderNumber: placed.orderNumber,
        amountMinor: placed.totalMinor,
        currency: placed.currency,
        description: `ShopGrade order ${placed.orderNumber}`,
        callbackUrl: absoluteAppUrl(env.APP_URL, callbackPath),
        expireBy: expiresAt,
        customer: {
          name: payload.shippingAddress.fullName,
          email,
          contact: payload.shippingAddress.phone,
        },
        notes: {
          orderId: placed.orderId,
          orderNumber: placed.orderNumber,
        },
      });
      result = {
        orderId: placed.orderId,
        orderNumber: placed.orderNumber,
        checkoutUrl: link.shortUrl,
        totalMinor: placed.totalMinor,
        currency: placed.currency,
        paymentMethod: "upi",
        requiresPayment: true,
        ...(guestAccessToken ? { guestAccessToken } : {}),
      };
      await db().$transaction(async (tx) => {
        await tx.payment.updateMany({
          where: { orderId: placed.orderId, provider: "razorpay" },
          data: { providerSessionId: link.id, status: "PROCESSING" },
        });
        await tx.idempotencyKey.update({
          where: { scope_key: { scope: "checkout", key } },
          data: {
            status: "COMPLETED",
            responseCode: 201,
            resourceId: placed.orderId,
            responseBody: toJsonObject(result),
          },
        });
      });
      orderFinalized = true;
    }

    metrics.ordersCreated.inc({ status: "created" });
    return result;
  } catch (error) {
    metrics.checkoutFailures.inc({
      reason: error instanceof ApiError ? error.code : "internal",
    });
    const rawMessage = error instanceof Error ? error.message : String(error);
    // The raw guest access token is embedded in provider callback URLs; make
    // sure it can never leak into logs or stored idempotency error payloads.
    const safeMessage = guestAccessToken
      ? rawMessage.split(guestAccessToken).join("[redacted]")
      : rawMessage;
    if (orderId && !orderFinalized) {
      try {
        await cancelUnpaidOrder(orderId, "checkout_failed", "RELEASED");
      } catch (cancelError) {
        logger.error(
          {
            orderId,
            err: cancelError instanceof Error ? cancelError.message : String(cancelError),
          },
          "failed to release reservations after checkout failure",
        );
      }
    }
    await markIdempotencyFailed(key, new Error(safeMessage));
    if (error instanceof ApiError) {
      if (safeMessage !== rawMessage) {
        throw new ApiError(error.status, error.code, safeMessage, {
          details: error.details,
          headers: error.headers,
        });
      }
      throw error;
    }
    logger.error({ err: safeMessage }, "checkout failed");
    throw new ApiError(502, "CHECKOUT_FAILED", "Unable to start payment. Please try again.");
  }
}
