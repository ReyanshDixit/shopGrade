import { beforeEach, expect, it, vi } from "vitest";
import { checkout } from "@/lib/services/checkout-service";
import { hashGuestToken } from "@/lib/services/cart-service";
import { sha256Hex } from "@/lib/crypto";
import { checkoutSchema } from "@/lib/validation/schemas";

const {
  dbMock,
  txMock,
  envState,
  createPendingOrder,
  confirmCodOrder,
  createStripeCheckoutSession,
  createRazorpayPaymentLink,
  cancelUnpaidOrder,
} = vi.hoisted(() => ({
  envState: { stripe: true, razorpay: false, codEnabled: true },
  dbMock: {
    $transaction: vi.fn(),
    cart: { findFirst: vi.fn() },
    idempotencyKey: {
      create: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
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
  confirmCodOrder: vi.fn(),
  createStripeCheckoutSession: vi.fn(),
  createRazorpayPaymentLink: vi.fn(),
  cancelUnpaidOrder: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: () => dbMock }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    LOG_LEVEL: "info",
    RESERVATION_TTL_MINUTES: 15,
    APP_URL: "http://localhost:3000",
    PAYMENTS_COD_ENABLED: envState.codEnabled ? undefined : false,
  }),
  isStripeConfigured: () => envState.stripe,
  isRazorpayConfigured: () => envState.razorpay,
}));
vi.mock("@/lib/payments/stripe", () => ({
  createStripeCheckoutSession,
}));
vi.mock("@/lib/payments/razorpay", () => ({
  createRazorpayPaymentLink,
}));
vi.mock("@/lib/services/order-service", () => ({
  createPendingOrder,
  confirmCodOrder,
}));
vi.mock("@/lib/services/inventory-service", () => ({
  cancelUnpaidOrder,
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

const basePayload = {
  shippingAddress: {
    fullName: "Test Customer",
    phone: "9876543210",
    line1: "123 Sample Road",
    city: "Pune",
    state: "Maharashtra",
    postalCode: "411001",
    country: "IN" as const,
  },
};

const payload = checkoutSchema.parse(basePayload);
const guestToken = "guest-cart-token";
const guestCartHash = hashGuestToken(guestToken);

beforeEach(() => {
  vi.clearAllMocks();
  envState.stripe = true;
  envState.razorpay = false;
  envState.codEnabled = true;
  dbMock.$transaction.mockImplementation(
    (callback: (transaction: typeof txMock) => unknown) => callback(txMock),
  );
  dbMock.cart.findFirst.mockResolvedValue({ id: "cart-1", items: [{}] });
  dbMock.idempotencyKey.create.mockResolvedValue({});
  dbMock.idempotencyKey.updateMany.mockResolvedValue({ count: 1 });
  txMock.$queryRaw.mockResolvedValue([
    { status: "ACTIVE", userId: "user-1", guestTokenHash: null },
  ]);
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
  confirmCodOrder.mockResolvedValue(undefined);
  createStripeCheckoutSession.mockResolvedValue({
    id: "cs_test_1",
    url: "https://checkout.stripe.com/c/pay/cs_test_1",
  });
  createRazorpayPaymentLink.mockResolvedValue({
    id: "plink_1",
    shortUrl: "https://rzp.io/i/abc123",
    status: "created",
  });
});

it("starts checkout for demo catalog listings", async () => {
  const result = await checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "test-key-123",
    payload,
  });

  expect(createPendingOrder).toHaveBeenCalledOnce();
  expect(createPendingOrder).toHaveBeenCalledWith(
    txMock,
    expect.objectContaining({
      userId: "user-1",
      email: "customer@example.com",
      paymentMethod: "card",
      provider: "stripe",
      guestAccessTokenHash: undefined,
    }),
  );
  expect(createStripeCheckoutSession).toHaveBeenCalledOnce();
  expect(createStripeCheckoutSession).toHaveBeenCalledWith(
    expect.objectContaining({
      userId: "user-1",
      successUrl: "http://localhost:3000/account?order=order-1",
      cancelUrl: "http://localhost:3000/cart?checkout=cancelled",
    }),
  );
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
    paymentMethod: "card",
    requiresPayment: true,
  });
  expect(result).not.toHaveProperty("guestAccessToken");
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

it("requires a valid email for guest checkout before claiming the idempotency key", async () => {
  await expect(
    checkout({
      user: null,
      identity: { userId: null, guestToken },
      idempotencyKey: "guest-key-123",
      payload,
    }),
  ).rejects.toMatchObject({
    status: 422,
    message: "Email is required for guest checkout",
  });
  expect(dbMock.idempotencyKey.create).not.toHaveBeenCalled();
  expect(createPendingOrder).not.toHaveBeenCalled();
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
});

it("hashes a fresh guest access token into the order and returns it once in the result", async () => {
  const guestPayload = checkoutSchema.parse({
    ...basePayload,
    email: "Guest@Example.com",
  });
  txMock.$queryRaw.mockResolvedValue([
    { status: "ACTIVE", userId: null, guestTokenHash: guestCartHash },
  ]);

  const result = await checkout({
    user: null,
    identity: { userId: null, guestToken },
    idempotencyKey: "guest-key-123",
    payload: guestPayload,
  });

  expect(dbMock.cart.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { guestTokenHash: guestCartHash, status: "ACTIVE" },
    }),
  );
  expect(result.guestAccessToken).toEqual(expect.any(String));
  expect((result.guestAccessToken ?? "").length).toBeGreaterThanOrEqual(32);
  const rawToken = result.guestAccessToken as string;

  expect(createPendingOrder).toHaveBeenCalledWith(
    txMock,
    expect.objectContaining({
      userId: null,
      email: "guest@example.com",
      guestAccessTokenHash: sha256Hex(rawToken),
      paymentMethod: "card",
      provider: "stripe",
    }),
  );
  expect(
    (createPendingOrder.mock.calls[0]?.[1] as { guestAccessTokenHash?: string })
      .guestAccessTokenHash,
  ).not.toBe(rawToken);
  expect(createStripeCheckoutSession).toHaveBeenCalledWith(
    expect.objectContaining({
      userId: null,
      successUrl: `http://localhost:3000/checkout/confirmation?order=order-1&access=${encodeURIComponent(rawToken)}`,
      cancelUrl: "http://localhost:3000/cart?checkout=cancelled",
    }),
  );
  expect(dbMock.idempotencyKey.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        scope: "checkout",
        key: "guest-key-123",
        userId: `guest:${sha256Hex(guestToken)}`,
      }),
    }),
  );
  expect(txMock.idempotencyKey.update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        status: "COMPLETED",
        responseBody: expect.objectContaining({
          paymentMethod: "card",
          requiresPayment: true,
          guestAccessToken: rawToken,
        }),
      }),
    }),
  );
  expect(result).toMatchObject({
    orderId: "order-1",
    checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_1",
    paymentMethod: "card",
    requiresPayment: true,
  });
});

it("rejects guest checkout when the cart belongs to a different cart token", async () => {
  const guestPayload = checkoutSchema.parse({
    ...basePayload,
    email: "guest@example.com",
  });
  txMock.$queryRaw.mockResolvedValue([
    {
      status: "ACTIVE",
      userId: null,
      guestTokenHash: hashGuestToken("another-guest-token"),
    },
  ]);

  await expect(
    checkout({
      user: null,
      identity: { userId: null, guestToken },
      idempotencyKey: "guest-key-123",
      payload: guestPayload,
    }),
  ).rejects.toThrow("This cart has already been checked out or modified");
  expect(createPendingOrder).not.toHaveBeenCalled();
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
});

it("places a Cash on Delivery guest order without Stripe and returns a confirmation URL", async () => {
  const codPayload = checkoutSchema.parse({
    ...basePayload,
    email: "guest@example.com",
    paymentMethod: "cod",
  });
  txMock.$queryRaw.mockResolvedValue([
    { status: "ACTIVE", userId: null, guestTokenHash: guestCartHash },
  ]);

  const result = await checkout({
    user: null,
    identity: { userId: null, guestToken },
    idempotencyKey: "cod-key-123",
    payload: codPayload,
  });

  expect(createPendingOrder).toHaveBeenCalledWith(
    txMock,
    expect.objectContaining({
      userId: null,
      paymentMethod: "cod",
      provider: "cod",
      guestAccessTokenHash: sha256Hex(result.guestAccessToken as string),
    }),
  );
  expect(confirmCodOrder).toHaveBeenCalledWith(
    txMock,
    expect.objectContaining({
      orderId: "order-1",
      orderNumber: "SG-261230-0001",
      userId: null,
      email: "guest@example.com",
    }),
  );
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
  expect(createRazorpayPaymentLink).not.toHaveBeenCalled();
  expect(cancelUnpaidOrder).not.toHaveBeenCalled();
  expect(result).toMatchObject({
    orderId: "order-1",
    orderNumber: "SG-261230-0001",
    checkoutUrl: `/checkout/confirmation?order=order-1&access=${encodeURIComponent(result.guestAccessToken as string)}`,
    totalMinor: 19700,
    currency: "INR",
    paymentMethod: "cod",
    requiresPayment: false,
    message: "Pay in cash when your order arrives.",
  });
  expect(txMock.idempotencyKey.update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        status: "COMPLETED",
        responseBody: expect.objectContaining({
          paymentMethod: "cod",
          requiresPayment: false,
          guestAccessToken: result.guestAccessToken,
        }),
      }),
    }),
  );
});

it("returns the account order URL for a signed-in Cash on Delivery order", async () => {
  const codPayload = checkoutSchema.parse({
    ...basePayload,
    paymentMethod: "cod",
  });

  const result = await checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "cod-key-456",
    payload: codPayload,
  });

  expect(result).toMatchObject({
    orderId: "order-1",
    checkoutUrl: "/account?order=order-1",
    paymentMethod: "cod",
    requiresPayment: false,
  });
  expect(result).not.toHaveProperty("guestAccessToken");
});

it("returns 503 when UPI is requested but Razorpay is not configured", async () => {
  const upiPayload = checkoutSchema.parse({
    ...basePayload,
    paymentMethod: "upi",
  });

  await expect(
    checkout({
      user: { id: "user-1", email: "customer@example.com" },
      idempotencyKey: "upi-key-123",
      payload: upiPayload,
    }),
  ).rejects.toMatchObject({
    status: 503,
    message: "UPI payments are not configured on this deployment",
  });
  expect(dbMock.idempotencyKey.create).not.toHaveBeenCalled();
  expect(createPendingOrder).not.toHaveBeenCalled();
  expect(createRazorpayPaymentLink).not.toHaveBeenCalled();
});

it("creates a Razorpay payment link for UPI orders and stores the link id on the payment", async () => {
  envState.razorpay = true;
  const upiPayload = checkoutSchema.parse({
    ...basePayload,
    paymentMethod: "upi",
  });

  const result = await checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "upi-key-456",
    payload: upiPayload,
  });

  expect(createPendingOrder).toHaveBeenCalledWith(
    txMock,
    expect.objectContaining({
      paymentMethod: "upi",
      provider: "razorpay",
    }),
  );
  expect(createRazorpayPaymentLink).toHaveBeenCalledWith(
    expect.objectContaining({
      orderId: "order-1",
      orderNumber: "SG-261230-0001",
      amountMinor: 19700,
      currency: "INR",
      callbackUrl: "http://localhost:3000/checkout/confirmation?order=order-1",
      customer: expect.objectContaining({
        name: "Test Customer",
        email: "customer@example.com",
        contact: "9876543210",
      }),
    }),
  );
  expect(txMock.payment.updateMany).toHaveBeenCalledWith({
    where: { orderId: "order-1", provider: "razorpay" },
    data: { providerSessionId: "plink_1", status: "PROCESSING" },
  });
  expect(result).toEqual({
    orderId: "order-1",
    orderNumber: "SG-261230-0001",
    checkoutUrl: "https://rzp.io/i/abc123",
    totalMinor: 19700,
    currency: "INR",
    paymentMethod: "upi",
    requiresPayment: true,
  });
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
});

it("returns 503 when Cash on Delivery is disabled by configuration", async () => {
  envState.codEnabled = false;
  const codPayload = checkoutSchema.parse({
    ...basePayload,
    paymentMethod: "cod",
  });

  await expect(
    checkout({
      user: { id: "user-1", email: "customer@example.com" },
      idempotencyKey: "cod-key-789",
      payload: codPayload,
    }),
  ).rejects.toMatchObject({
    status: 503,
    message: "Cash on Delivery is not available on this deployment",
  });
  expect(createPendingOrder).not.toHaveBeenCalled();
});
