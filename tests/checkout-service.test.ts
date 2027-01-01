import { beforeEach, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { checkout } from "@/lib/services/checkout-service";
import { hashGuestToken } from "@/lib/services/cart-service";
import { sha256Hex, stableRequestHash } from "@/lib/crypto";
import { checkoutSchema } from "@/lib/validation/schemas";

const {
  dbMock,
  txMock,
  envState,
  createPendingOrder,
  confirmCodOrder,
  confirmDemoOrder,
  createStripeCheckoutSession,
  createRazorpayPaymentLink,
  cancelUnpaidOrder,
} = vi.hoisted(() => ({
  envState: { stripe: true, razorpay: false, codEnabled: true, demoMode: false as boolean | undefined },
  dbMock: {
    $transaction: vi.fn(),
    cart: { findFirst: vi.fn() },
    order: { findUnique: vi.fn() },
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
  confirmDemoOrder: vi.fn(),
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
    PAYMENTS_DEMO_MODE: envState.demoMode,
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
  confirmDemoOrder,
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
  envState.demoMode = false;
  dbMock.$transaction.mockImplementation(
    (callback: (transaction: typeof txMock) => unknown) => callback(txMock),
  );
  dbMock.cart.findFirst.mockResolvedValue({ id: "cart-1", ...freshCart("SUPPLIER") });
  dbMock.idempotencyKey.findUnique.mockResolvedValue(null);
  dbMock.order.findUnique.mockResolvedValue(freshCart("SUPPLIER"));
  dbMock.idempotencyKey.create.mockResolvedValue({});
  dbMock.idempotencyKey.updateMany.mockResolvedValue({ count: 1 });
  txMock.$queryRaw.mockImplementation((parts: TemplateStringsArray) =>
    Promise.resolve(parts.join(" ").includes('FROM "Product"')
      ? [{ id: "product-1" }]
      : [{ status: "ACTIVE", userId: "user-1", guestTokenHash: null }]),
  );
  txMock.cart.findUnique.mockResolvedValue(freshCart("SUPPLIER"));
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
  confirmDemoOrder.mockResolvedValue(undefined);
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

it("starts live-mode checkout only for supplier catalog listings", async () => {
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
  txMock.$queryRaw.mockResolvedValueOnce([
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
      where: { userId: null, guestTokenHash: guestCartHash, status: "ACTIVE" },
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
  txMock.$queryRaw.mockResolvedValueOnce([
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
  txMock.$queryRaw.mockResolvedValueOnce([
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


it.each(["card", "upi", "cod"] as const)("rejects real %s before any checkout claim in default demo mode", async (paymentMethod) => {
  envState.demoMode = undefined;
  envState.razorpay = true;
  await expect(checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "test-demo-block",
    payload: { ...payload, paymentMethod },
  })).rejects.toMatchObject({ status: 503 });
  expect(dbMock.idempotencyKey.create).not.toHaveBeenCalled();
  expect(createPendingOrder).not.toHaveBeenCalled();
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
  expect(createRazorpayPaymentLink).not.toHaveBeenCalled();
  expect(confirmCodOrder).not.toHaveBeenCalled();
});

it("does not accept demo receipts when external payment mode is explicitly selected", async () => {
  envState.demoMode = false;
  await expect(checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "test-demo-disabled",
    payload: { ...payload, paymentMethod: "demo" },
  })).rejects.toMatchObject({ status: 503 });
  expect(dbMock.idempotencyKey.create).not.toHaveBeenCalled();
});

it("atomically finalizes a simulated checkout and never calls a payment provider", async () => {
  envState.demoMode = true;
  envState.razorpay = true;
  dbMock.cart.findFirst.mockResolvedValue({ id: "cart-1", ...freshCart("DEMO") });
  txMock.cart.findUnique.mockResolvedValue(freshCart("DEMO"));
  const result = await checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "test-demo-placed",
    payload: { ...payload, paymentMethod: "demo" },
  });
  expect(createPendingOrder).toHaveBeenCalledWith(txMock, expect.objectContaining({
    userId: "user-1", paymentMethod: "demo", provider: "demo",
  }));
  expect(confirmDemoOrder).toHaveBeenCalledWith(txMock, {
    orderId: "order-1",
    estimate: expect.objectContaining({ zone: "metro", etaFrom: expect.any(String), etaTo: expect.any(String) }),
  });
  expect(dbMock.$transaction).toHaveBeenCalledOnce();
  expect(txMock.cart.update).toHaveBeenCalledWith({ where: { id: "cart-1" }, data: { status: "CONVERTED" } });
  expect(txMock.idempotencyKey.update).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ status: "COMPLETED", resourceId: "order-1", responseBody: result }),
  }));
  expect(result).toMatchObject({
    orderId: "order-1", paymentMethod: "demo", requiresPayment: false,
    checkoutUrl: "/checkout/confirmation?order=order-1", message: expect.stringContaining("No money"),
  });
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
  expect(createRazorpayPaymentLink).not.toHaveBeenCalled();
  expect(confirmCodOrder).not.toHaveBeenCalled();
});

it("rejects a mismatched signed-in cart identity before claiming checkout", async () => {
  envState.demoMode = true;
  await expect(checkout({
    user: { id: "user-1", email: "customer@example.com" },
    identity: { userId: "user-2", guestToken: null },
    idempotencyKey: "test-demo-scope",
    payload: { ...payload, paymentMethod: "demo" },
  })).rejects.toMatchObject({ status: 409 });
  expect(dbMock.idempotencyKey.create).not.toHaveBeenCalled();
});


it("replays the same demo receipt but never leaks another shopper's idempotency result", async () => {
  envState.demoMode = true;
  const demoPayload = { ...payload, paymentMethod: "demo" as const };
  const result = { orderId: "order-1", orderNumber: "SG-ORDER", checkoutUrl: "/checkout/confirmation?order=order-1",
    currency: "INR", totalMinor: 19700, paymentMethod: "demo", requiresPayment: false };
  dbMock.idempotencyKey.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("duplicate", {
    code: "P2002", clientVersion: "6.19.0",
  }));
  const requestHash = stableRequestHash({
    userId: "user-1", shippingAddress: demoPayload.shippingAddress,
    billingAddress: demoPayload.billingAddress ?? null, email: demoPayload.email ?? null,
    notes: demoPayload.notes ?? "", paymentMethod: "demo",
  });
  dbMock.idempotencyKey.findUnique.mockResolvedValue({
    id: "record-1", userId: "user-1", requestHash, status: "COMPLETED", responseBody: result,
  });
  const request = {
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "test-demo-replay",
    payload: demoPayload,
  };
  await expect(checkout(request)).resolves.toEqual(result);
  await expect(checkout({
    ...request, user: { id: "user-2", email: "outsider@example.com" },
  })).rejects.toMatchObject({ status: 409 });
  expect(createPendingOrder).not.toHaveBeenCalled();
  expect(confirmDemoOrder).not.toHaveBeenCalled();
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
  expect(createRazorpayPaymentLink).not.toHaveBeenCalled();
});


it.each(["card", "upi", "cod"] as const)("rejects demo catalog with %s even when live mode is enabled before any mutation", async (paymentMethod) => {
  envState.demoMode = false;
  envState.razorpay = true;
  dbMock.cart.findFirst.mockResolvedValue({ id: "cart-1", ...freshCart("DEMO") });
  await expect(checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "demo-live-block",
    payload: { ...payload, paymentMethod },
  })).rejects.toMatchObject({ status: 409 });
  expect(dbMock.idempotencyKey.create).not.toHaveBeenCalled();
  expect(dbMock.$transaction).not.toHaveBeenCalled();
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
  expect(createRazorpayPaymentLink).not.toHaveBeenCalled();
  expect(confirmCodOrder).not.toHaveBeenCalled();
});

it("protects supplier inventory from a no-charge demo checkout", async () => {
  envState.demoMode = true;
  await expect(checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "demo-supplier-block",
    payload: { ...payload, paymentMethod: "demo" },
  })).rejects.toMatchObject({ status: 409 });
  expect(dbMock.idempotencyKey.create).not.toHaveBeenCalled();
  expect(dbMock.$transaction).not.toHaveBeenCalled();
});

it("revalidates catalog source inside the locked cart transaction", async () => {
  txMock.cart.findUnique.mockResolvedValue(freshCart("DEMO"));
  await expect(checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "demo-race-block",
    payload,
  })).rejects.toMatchObject({ status: 409 });
  expect(createPendingOrder).not.toHaveBeenCalled();
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
});

it("blocks a legacy live provider link from a stored demo-catalog idempotency result", async () => {
  const result = { orderId: "order-1", orderNumber: "SG-LEGACY", checkoutUrl: "https://example.invalid/pay",
    currency: "INR", totalMinor: 19700, paymentMethod: "card", requiresPayment: true };
  const requestHash = stableRequestHash({
    userId: "user-1", shippingAddress: payload.shippingAddress,
    billingAddress: payload.billingAddress ?? null, email: payload.email ?? null,
    notes: payload.notes ?? "", paymentMethod: "card",
  });
  dbMock.idempotencyKey.findUnique.mockResolvedValue({
    id: "record-1", userId: "user-1", requestHash, status: "COMPLETED", responseBody: result,
  });
  dbMock.order.findUnique.mockResolvedValue(freshCart("DEMO"));
  await expect(checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "legacy-order-key",
    payload,
  })).rejects.toMatchObject({ status: 409 });
  expect(dbMock.idempotencyKey.create).not.toHaveBeenCalled();
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
});


it("locks catalog products deterministically before source validation and inventory reservation", async () => {
  await checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "product-lock-order",
    payload,
  });
  const calls = txMock.$queryRaw.mock.calls;
  expect(calls[0]?.[0].join(" ")).toContain('FROM "Cart"');
  expect(calls[1]?.[0].join(" ")).toMatch(/ORDER BY p\."id"\s+FOR SHARE/);
  expect(txMock.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(txMock.cart.findUnique.mock.invocationCallOrder[0]!);
  expect(txMock.cart.findUnique.mock.invocationCallOrder[0]).toBeLessThan(createPendingOrder.mock.invocationCallOrder[0]!);
});

it("aborts if cart product selection changes after the product locks are acquired", async () => {
  txMock.$queryRaw.mockResolvedValueOnce([{ status: "ACTIVE", userId: "user-1", guestTokenHash: null }]);
  txMock.$queryRaw.mockResolvedValueOnce([{ id: "old-product" }]);
  await expect(checkout({
    user: { id: "user-1", email: "customer@example.com" },
    idempotencyKey: "product-lock-changed",
    payload,
  })).rejects.toMatchObject({ status: 409 });
  expect(createPendingOrder).not.toHaveBeenCalled();
  expect(createStripeCheckoutSession).not.toHaveBeenCalled();
});
