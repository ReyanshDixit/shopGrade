import { describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { classifyStripeEvent } from "@/lib/services/webhook-service";

function event(type: string, object: Record<string, unknown>): Stripe.Event {
  return {
    id: `evt_${type}`,
    object: "event",
    type,
    data: { object },
  } as unknown as Stripe.Event;
}

describe("classifyStripeEvent", () => {
  it("classifies a paid checkout session using metadata orderId", () => {
    const result = classifyStripeEvent(
      event("checkout.session.completed", {
        id: "cs_123",
        payment_status: "paid",
        payment_intent: "pi_123",
        metadata: { orderId: "order_1" },
      }),
    );
    expect(result).toEqual({
      kind: "payment_succeeded",
      orderId: "order_1",
      sessionId: "cs_123",
      paymentIntentId: "pi_123",
      amountMinor: null,
      currency: null,
    });
  });

  it("falls back to client_reference_id and handles expanded payment_intent", () => {
    const result = classifyStripeEvent(
      event("checkout.session.completed", {
        id: "cs_124",
        payment_status: "no_payment_required",
        payment_intent: { id: "pi_expanded" },
        client_reference_id: "order_2",
        metadata: {},
      }),
    );
    expect(result).toEqual({
      kind: "payment_succeeded",
      orderId: "order_2",
      sessionId: "cs_124",
      paymentIntentId: "pi_expanded",
      amountMinor: null,
      currency: null,
    });
  });

  it("ignores unpaid or anonymous checkout sessions", () => {
    expect(
      classifyStripeEvent(
        event("checkout.session.completed", {
          id: "cs_125",
          payment_status: "unpaid",
          metadata: { orderId: "order_3" },
        }),
      ),
    ).toEqual({ kind: "ignored" });
    expect(
      classifyStripeEvent(event("checkout.session.completed", { id: "cs_126", payment_status: "paid" })),
    ).toEqual({ kind: "ignored" });
  });

  it("classifies payment_intent.succeeded and payment failures", () => {
    expect(
      classifyStripeEvent(
        event("payment_intent.succeeded", {
          id: "pi_200",
          amount_received: 15000,
          currency: "inr",
          metadata: { orderId: "order_4" },
        }),
      ),
    ).toEqual({
      kind: "payment_succeeded",
      orderId: "order_4",
      sessionId: null,
      paymentIntentId: "pi_200",
      amountMinor: 15000,
      currency: "inr",
    });

    expect(
      classifyStripeEvent(
        event("payment_intent.payment_failed", {
          id: "pi_201",
          metadata: { orderId: "order_5" },
          last_payment_error: { message: "Card declined" },
        }),
      ),
    ).toEqual({
      kind: "payment_failed",
      orderId: "order_5",
      paymentIntentId: "pi_201",
      reason: "Card declined",
    });

    expect(
      classifyStripeEvent(
        event("payment_intent.payment_failed", { id: "pi_202", metadata: {} }),
      ),
    ).toEqual({
      kind: "payment_failed",
      orderId: null,
      paymentIntentId: "pi_202",
      reason: "payment_failed",
    });
  });

  it("classifies checkout.session.expired", () => {
    expect(
      classifyStripeEvent(
        event("checkout.session.expired", { id: "cs_300", metadata: { orderId: "order_6" } }),
      ),
    ).toEqual({ kind: "session_expired", orderId: "order_6", sessionId: "cs_300" });
  });

  it("distinguishes full and partial refunds", () => {
    expect(
      classifyStripeEvent(
        event("charge.refunded", {
          id: "ch_1",
          metadata: { orderId: "order_7" },
          payment_intent: "pi_300",
          refunded: true,
          amount: 1000,
          amount_refunded: 1000,
        }),
      ),
    ).toEqual({
      kind: "charge_refunded",
      orderId: "order_7",
      paymentIntentId: "pi_300",
      fullRefund: true,
    });

    expect(
      classifyStripeEvent(
        event("charge.refunded", {
          id: "ch_2",
          metadata: {},
          payment_intent: { id: "pi_301" },
          refunded: false,
          amount: 1000,
          amount_refunded: 400,
        }),
      ),
    ).toEqual({
      kind: "charge_refunded",
      orderId: null,
      paymentIntentId: "pi_301",
      fullRefund: false,
    });
  });

  it("ignores unrelated event types", () => {
    expect(classifyStripeEvent(event("customer.created", { id: "cus_1" }))).toEqual({
      kind: "ignored",
    });
  });
});
