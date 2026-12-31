import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyRazorpayEvent,
  createRazorpayPaymentLink,
  handleRazorpayEvent,
  razorpayWebhookSignature,
  resetRazorpayFetch,
  setRazorpayFetch,
  verifyRazorpayWebhookSignature,
  type RazorpayWebhookPayload,
} from "@/lib/payments/razorpay";
import { checkoutSchema } from "@/lib/validation/schemas";

const { envState, dbMock, txMock, markOrderPaidMock } = vi.hoisted(() => ({
  envState: {
    keyId: "rzp_test_key" as string | null,
    keySecret: "rzp_test_secret" as string | null,
    webhookSecret: "whsec_test_secret" as string | null,
  },
  dbMock: {
    $transaction: vi.fn(),
    webhookEvent: {
      create: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
  },
  txMock: {
    payment: { updateMany: vi.fn() },
    orderEvent: { create: vi.fn() },
  },
  markOrderPaidMock: vi.fn(),
}));

vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    LOG_LEVEL: "silent",
    RAZORPAY_KEY_ID: envState.keyId ?? undefined,
    RAZORPAY_KEY_SECRET: envState.keySecret ?? undefined,
    RAZORPAY_WEBHOOK_SECRET: envState.webhookSecret ?? undefined,
  }),
  isRazorpayConfigured: () => Boolean(envState.keyId && envState.keySecret),
}));

vi.mock("@/lib/db", () => ({ db: () => dbMock }));

vi.mock("@/lib/services/order-service", () => ({
  markOrderPaid: markOrderPaidMock,
}));

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  const ok = init.ok ?? true;
  const status = init.status ?? (ok ? 200 : 400);
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

const fakeFetch = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  envState.keyId = "rzp_test_key";
  envState.keySecret = "rzp_test_secret";
  envState.webhookSecret = "whsec_test_secret";
  setRazorpayFetch(fakeFetch as unknown as typeof fetch);
  dbMock.$transaction.mockImplementation(
    (callback: (transaction: typeof txMock) => unknown) => callback(txMock),
  );
  dbMock.webhookEvent.create.mockResolvedValue({});
  dbMock.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
  txMock.payment.updateMany.mockResolvedValue({ count: 1 });
  txMock.orderEvent.create.mockResolvedValue({});
  markOrderPaidMock.mockResolvedValue({
    applied: true,
    orderId: "order-1",
    orderNumber: "SG-1",
  });
});

afterEach(() => {
  resetRazorpayFetch();
});

describe("checkout payment method schema", () => {
  const shippingAddress = {
    fullName: "Test Customer",
    phone: "9876543210",
    line1: "123 Sample Road",
    city: "Pune",
    state: "Maharashtra",
    postalCode: "411001",
  };

  it("defaults to card and accepts upi and cod", () => {
    expect(checkoutSchema.parse({ shippingAddress }).paymentMethod).toBe("card");
    expect(
      checkoutSchema.parse({ shippingAddress, paymentMethod: "upi" }).paymentMethod,
    ).toBe("upi");
    expect(
      checkoutSchema.parse({ shippingAddress, paymentMethod: "cod" }).paymentMethod,
    ).toBe("cod");
    expect(
      checkoutSchema.safeParse({ shippingAddress, paymentMethod: "cash" }).success,
    ).toBe(false);
  });
});

describe("createRazorpayPaymentLink", () => {
  it("creates a payment link through the Razorpay REST API with Basic auth and paise amount", async () => {
    fakeFetch.mockResolvedValue(
      jsonResponse({ id: "plink_1", short_url: "https://rzp.io/i/abc", status: "created" }),
    );
    const expireBy = new Date("2026-12-30T12:00:00.000Z");
    const callbackUrl =
      "https://shop.example.com/checkout/confirmation?order=order-1&access=token-123";

    const result = await createRazorpayPaymentLink({
      orderId: "order-1",
      orderNumber: "SG-1",
      amountMinor: 19700,
      currency: "INR",
      description: "ShopGrade order SG-1",
      callbackUrl,
      expireBy,
      customer: {
        name: "Test Buyer",
        email: "buyer@example.com",
        contact: "9876543210",
      },
      notes: { source: "web" },
    });

    expect(result).toEqual({
      id: "plink_1",
      shortUrl: "https://rzp.io/i/abc",
      status: "created",
    });
    expect(fakeFetch).toHaveBeenCalledOnce();
    const [url, init] = fakeFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/payment_links");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from("rzp_test_key:rzp_test_secret").toString("base64")}`,
    );
    expect(headers["Content-Type"]).toBe("application/json");
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).toEqual({
      amount: 19700,
      currency: "INR",
      description: "ShopGrade order SG-1",
      callback_url: callbackUrl,
      callback_method: "get",
      expire_by: Math.floor(expireBy.getTime() / 1000),
      notes: {
        orderId: "order-1",
        orderNumber: "SG-1",
        source: "web",
      },
      customer: {
        name: "Test Buyer",
        email: "buyer@example.com",
        contact: "9876543210",
      },
    });
  });

  it("throws a 503 when Razorpay is not configured", async () => {
    envState.keyId = null;
    envState.keySecret = null;

    await expect(
      createRazorpayPaymentLink({
        orderId: "order-1",
        orderNumber: "SG-1",
        amountMinor: 19700,
        currency: "INR",
        description: "ShopGrade order SG-1",
        callbackUrl: "https://shop.example.com/checkout/confirmation?order=order-1",
        expireBy: new Date("2026-12-30T12:00:00.000Z"),
      }),
    ).rejects.toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "UPI payments are not configured on this deployment",
    });
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it("surfaces provider errors as a 502", async () => {
    fakeFetch.mockResolvedValue(
      jsonResponse(
        { error: { description: "Authentication failed" } },
        { ok: false, status: 401 },
      ),
    );

    await expect(
      createRazorpayPaymentLink({
        orderId: "order-1",
        orderNumber: "SG-1",
        amountMinor: 19700,
        currency: "INR",
        description: "ShopGrade order SG-1",
        callbackUrl: "https://shop.example.com/checkout/confirmation?order=order-1",
        expireBy: new Date("2026-12-30T12:00:00.000Z"),
      }),
    ).rejects.toMatchObject({ status: 502, code: "PAYMENT_PROVIDER_ERROR" });
  });
});

describe("Razorpay webhook signatures", () => {
  const rawBody = JSON.stringify({ event: "payment.captured", payload: {} });

  it("accepts a valid HMAC-SHA256 signature and rejects tampered or missing signatures", () => {
    const signature = razorpayWebhookSignature(rawBody, "whsec_test_secret");
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
    expect(() => verifyRazorpayWebhookSignature(rawBody, signature)).not.toThrow();
    expect(() =>
      verifyRazorpayWebhookSignature(rawBody, signature.toUpperCase()),
    ).not.toThrow();
    expect(() =>
      verifyRazorpayWebhookSignature(`${rawBody} `, signature),
    ).toThrow("Invalid Razorpay webhook signature");
    expect(() => verifyRazorpayWebhookSignature(rawBody, "deadbeef")).toThrow(
      "Invalid Razorpay webhook signature",
    );
    expect(() => verifyRazorpayWebhookSignature(rawBody, null)).toThrow(
      "Missing Razorpay webhook signature",
    );
  });

  it("returns 503 when the webhook secret is not configured", () => {
    envState.webhookSecret = null;
    expect(() =>
      verifyRazorpayWebhookSignature(rawBody, "anything"),
    ).toThrow("Razorpay webhooks are not configured");
  });
});

describe("Razorpay event classification and processing", () => {
  it("classifies payment.captured, payment_link.paid and payment.failed from notes", () => {
    const captured: RazorpayWebhookPayload = {
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_1",
            amount: 19700,
            currency: "INR",
            notes: { orderId: "order-1" },
          },
        },
      },
    };
    expect(classifyRazorpayEvent(captured)).toEqual({
      kind: "payment_succeeded",
      orderId: "order-1",
      paymentId: "pay_1",
      paymentLinkId: null,
      amountMinor: 19700,
      currency: "inr",
    });

    const linkPaid: RazorpayWebhookPayload = {
      event: "payment_link.paid",
      payload: {
        payment_link: {
          entity: {
            id: "plink_1",
            amount: 19700,
            amount_paid: 19700,
            currency: "INR",
            notes: { orderId: "order-2", orderNumber: "SG-2" },
          },
        },
        payment: {
          entity: {
            id: "pay_2",
            amount: 19700,
            currency: "INR",
          },
        },
      },
    };
    expect(classifyRazorpayEvent(linkPaid)).toEqual({
      kind: "payment_succeeded",
      orderId: "order-2",
      paymentId: "pay_2",
      paymentLinkId: "plink_1",
      amountMinor: 19700,
      currency: "inr",
    });

    const failed: RazorpayWebhookPayload = {
      event: "payment.failed",
      payload: {
        payment: {
          entity: {
            id: "pay_3",
            amount: 19700,
            currency: "INR",
            notes: { orderId: "order-3" },
            error_description: "Insufficient funds",
          },
        },
      },
    };
    expect(classifyRazorpayEvent(failed)).toEqual({
      kind: "payment_failed",
      orderId: "order-3",
      paymentId: "pay_3",
      reason: "Insufficient funds",
    });

    expect(
      classifyRazorpayEvent({
        event: "payment.captured",
        payload: { payment: { entity: { id: "pay_4", notes: {} } } },
      }),
    ).toEqual({ kind: "ignored" });
    expect(classifyRazorpayEvent({ event: "refund.created" })).toEqual({
      kind: "ignored",
    });
  });

  it("marks the order paid with the razorpay provider and records the event", async () => {
    const payload: RazorpayWebhookPayload = {
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_1",
            amount: 19700,
            currency: "INR",
            notes: { orderId: "order-1", orderNumber: "SG-1" },
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = razorpayWebhookSignature(rawBody, "whsec_test_secret");

    const outcome = await handleRazorpayEvent(rawBody, {
      signature,
      eventId: "evt_rzp_1",
    });

    expect(outcome).toEqual({ duplicate: false, result: "paid" });
    expect(markOrderPaidMock).toHaveBeenCalledWith(
      "order-1",
      expect.objectContaining({
        provider: "razorpay",
        amountMinor: 19700,
        currency: "inr",
        providerPaymentIntentId: "pay_1",
      }),
    );
    expect(dbMock.webhookEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          provider: "razorpay",
          eventId: "evt_rzp_1",
          type: "payment.captured",
          status: "PROCESSING",
        }),
      }),
    );
    expect(dbMock.webhookEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { provider: "razorpay", eventId: "evt_rzp_1" },
        data: expect.objectContaining({ status: "PROCESSED" }),
      }),
    );
  });

  it("marks the order paid from a payment_link.paid event using the payment link id", async () => {
    const payload: RazorpayWebhookPayload = {
      event: "payment_link.paid",
      payload: {
        payment_link: {
          entity: {
            id: "plink_1",
            amount: 19700,
            amount_paid: 19700,
            currency: "INR",
            notes: { orderId: "order-1", orderNumber: "SG-1" },
          },
        },
        payment: {
          entity: { id: "pay_9", amount: 19700, currency: "INR" },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = razorpayWebhookSignature(rawBody, "whsec_test_secret");

    const outcome = await handleRazorpayEvent(rawBody, {
      signature,
      eventId: "evt_rzp_link",
    });

    expect(outcome).toEqual({ duplicate: false, result: "paid" });
    expect(markOrderPaidMock).toHaveBeenCalledWith(
      "order-1",
      expect.objectContaining({
        provider: "razorpay",
        amountMinor: 19700,
        currency: "inr",
        providerSessionId: "plink_1",
        providerPaymentIntentId: "pay_9",
      }),
    );
  });

  it("records payment.failed events without marking the order paid", async () => {
    const payload: RazorpayWebhookPayload = {
      event: "payment.failed",
      payload: {
        payment: {
          entity: {
            id: "pay_5",
            amount: 19700,
            currency: "INR",
            notes: { orderId: "order-1" },
            error_description: "Insufficient funds",
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = razorpayWebhookSignature(rawBody, "whsec_test_secret");

    const outcome = await handleRazorpayEvent(rawBody, {
      signature,
      eventId: "evt_rzp_failed",
    });

    expect(outcome).toEqual({ duplicate: false, result: "payment_failed_recorded" });
    expect(markOrderPaidMock).not.toHaveBeenCalled();
    expect(txMock.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          orderId: "order-1",
          provider: "razorpay",
        }),
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
    expect(txMock.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ orderId: "order-1", type: "payment.failed" }),
      }),
    );
  });

  it("treats duplicate event ids as already processed without side effects", async () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint failed on the fields: (`provider`,`eventId`)",
      { code: "P2002", clientVersion: "6.19.0" },
    );
    dbMock.webhookEvent.create.mockRejectedValueOnce(duplicate);
    dbMock.webhookEvent.findUnique.mockResolvedValue({ status: "PROCESSED" });

    const payload: RazorpayWebhookPayload = {
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_1",
            amount: 19700,
            currency: "INR",
            notes: { orderId: "order-1" },
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = razorpayWebhookSignature(rawBody, "whsec_test_secret");

    const outcome = await handleRazorpayEvent(rawBody, {
      signature,
      eventId: "evt_rzp_1",
    });

    expect(outcome).toEqual({ duplicate: true, result: "processed" });
    expect(markOrderPaidMock).not.toHaveBeenCalled();
  });

  it("rejects webhook calls with an invalid signature before recording the event", async () => {
    const rawBody = JSON.stringify({ event: "payment.captured", payload: {} });

    await expect(
      handleRazorpayEvent(rawBody, { signature: "invalid", eventId: "evt_bad" }),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_SIGNATURE" });
    expect(dbMock.webhookEvent.create).not.toHaveBeenCalled();
    expect(markOrderPaidMock).not.toHaveBeenCalled();
  });
});
