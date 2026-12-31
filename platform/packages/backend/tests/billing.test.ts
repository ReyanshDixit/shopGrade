import { describe, expect, it } from "vitest";
import type { Workspace } from "../src/repository";
import {
  BillingError,
  MockBillingProvider,
  StripeBillingProvider,
  createBillingProvider,
  signStripeWebhook,
} from "../src/billing";
import type { BillingConfig } from "../src/config";

const workspace: Workspace = {
  id: "ws_agency_12345",
  name: "Moss Agency",
  plan: "free",
  createdAt: "2026-12-01T00:00:00.000Z",
  billingCustomerId: null,
  stripeSubscriptionId: null,
  whiteLabelName: null,
};

const stripeConfig: BillingConfig = {
  provider: "stripe",
  stripeSecretKey: "sk_test_123",
  stripeWebhookSecret: "whsec_test_secret",
  pricePro: "price_pro",
  priceAgency: "price_agency",
  successUrl: "https://app.shopgrade.example/app?billing=success",
  cancelUrl: "https://app.shopgrade.example/app?billing=cancelled",
};

describe("billing providers", () => {
  it("selects mock by default and stripe when configured", () => {
    expect(createBillingProvider({ ...stripeConfig, provider: "mock" }).name).toBe("mock");
    expect(createBillingProvider(stripeConfig).name).toBe("stripe");
  });

  it("mock provider returns a local checkout URL and rejects the free plan", async () => {
    const provider = new MockBillingProvider("https://app.shopgrade.example/app?billing=success");
    const checkout = await provider.createCheckout({
      workspace,
      plan: "pro",
      successUrl: "https://app.shopgrade.example/app?billing=success",
      cancelUrl: "https://app.shopgrade.example/app?billing=cancelled",
    });
    expect(checkout.provider).toBe("mock");
    expect(checkout.url).toContain("https://app.shopgrade.example/app?billing=mock&plan=pro&workspace=ws_agency_12345");
    await expect(
      provider.createCheckout({
        workspace,
        plan: "free",
        successUrl: "https://app.shopgrade.example/",
        cancelUrl: "https://app.shopgrade.example/",
      }),
    ).rejects.toBeInstanceOf(BillingError);
    expect(provider.verifyWebhook()).toEqual({ type: "ignored", eventType: "mock" });
  });

  it("stripe checkout posts a subscription session with workspace metadata", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const provider = new StripeBillingProvider(stripeConfig, { fetchImpl, now: () => 1_800_000_000_000 });
    const checkout = await provider.createCheckout({
      workspace,
      plan: "agency",
      successUrl: "https://app.shopgrade.example/app?billing=success",
      cancelUrl: "https://app.shopgrade.example/app?billing=cancelled",
    });
    expect(checkout).toEqual({
      url: "https://checkout.stripe.com/c/pay/cs_test_1",
      provider: "stripe",
      plan: "agency",
      mode: "subscription",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.stripe.com/v1/checkout/sessions");
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer sk_test_123");
    const body = new URLSearchParams(String(calls[0]?.init.body));
    expect(body.get("mode")).toBe("subscription");
    expect(body.get("line_items[0][price]")).toBe("price_agency");
    expect(body.get("client_reference_id")).toBe(workspace.id);
    expect(body.get("metadata[workspace_id]")).toBe(workspace.id);
    expect(body.get("success_url")).toContain("session_id=%7BCHECKOUT_SESSION_ID%7D");
  });

  it("stripe surfaces upstream errors and requires a customer for the portal", async () => {
    const failing = new StripeBillingProvider(stripeConfig, {
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: { message: "No such price" } }), { status: 400 })) as typeof fetch,
    });
    await expect(
      failing.createCheckout({
        workspace,
        plan: "pro",
        successUrl: "https://app.example/?billing=success",
        cancelUrl: "https://app.example/",
      }),
    ).rejects.toMatchObject({ code: "STRIPE_ERROR", statusCode: 502 });
    await expect(failing.createPortal(workspace)).rejects.toMatchObject({ code: "NO_CUSTOMER", statusCode: 400 });
    const unconfigured = new StripeBillingProvider({ ...stripeConfig, stripeSecretKey: "" });
    await expect(unconfigured.createPortal({ ...workspace, billingCustomerId: "cus_1" })).rejects.toMatchObject({
      code: "BILLING_NOT_CONFIGURED",
    });
  });

  it("creates a portal session for an existing customer", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ url: "https://billing.stripe.com/p/session/1" }), { status: 200 })) as typeof fetch;
    const provider = new StripeBillingProvider(stripeConfig, { fetchImpl });
    const portal = await provider.createPortal({ ...workspace, billingCustomerId: "cus_123" });
    expect(portal.url).toBe("https://billing.stripe.com/p/session/1");
  });

  it("verifies signed Stripe webhooks and derives plan changes", () => {
    const provider = new StripeBillingProvider(stripeConfig);
    const now = 1_800_000_000_000;
    const timestamp = Math.floor(now / 1000);
    const checkoutPayload = JSON.stringify({
      id: "evt_checkout_abc",
      type: "checkout.session.completed",
      data: {
        object: {
          client_reference_id: workspace.id,
          customer: "cus_abc",
          subscription: "sub_abc",
          metadata: { plan: "pro" },
        },
      },
    });
    const checkoutEvent = provider.verifyWebhook(
      checkoutPayload,
      signStripeWebhook(checkoutPayload, stripeConfig.stripeWebhookSecret, timestamp),
      now,
    );
    expect(checkoutEvent).toEqual({
      type: "checkout.completed",
      eventId: "evt_checkout_abc",
      workspaceId: workspace.id,
      customerId: "cus_abc",
      subscriptionId: "sub_abc",
      plan: "pro",
    });

    const updatePayload = JSON.stringify({
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_abc",
          customer: "cus_abc",
          status: "active",
          metadata: { workspace_id: workspace.id },
          items: { data: [{ price: { id: "price_agency" } }] },
        },
      },
    });
    const updateEvent = provider.verifyWebhook(
      updatePayload,
      signStripeWebhook(updatePayload, stripeConfig.stripeWebhookSecret, timestamp),
      now,
    );
    expect(updateEvent).toMatchObject({
      type: "subscription.changed",
      workspaceId: workspace.id,
      plan: "agency",
      active: true,
    });

    const cancelledPayload = JSON.stringify({
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_abc", customer: "cus_abc", status: "canceled" } },
    });
    const cancelled = provider.verifyWebhook(
      cancelledPayload,
      signStripeWebhook(cancelledPayload, stripeConfig.stripeWebhookSecret, timestamp),
      now,
    );
    expect(cancelled).toMatchObject({ type: "subscription.changed", active: false, plan: "pro" });

    const noise = JSON.stringify({ type: "invoice.created", data: { object: {} } });
    expect(provider.verifyWebhook(noise, signStripeWebhook(noise, stripeConfig.stripeWebhookSecret, timestamp), now)).toEqual({
      type: "ignored",
      eventType: "invoice.created",
    });
  });

  it("rejects tampered, expired and malformed webhook signatures", () => {
    const provider = new StripeBillingProvider(stripeConfig);
    const now = 1_800_000_000_000;
    const timestamp = Math.floor(now / 1000);
    const payload = JSON.stringify({ type: "checkout.session.completed", data: { object: {} } });
    const good = signStripeWebhook(payload, stripeConfig.stripeWebhookSecret, timestamp);
    expect(() => provider.verifyWebhook(payload + " ", good, now)).toThrowError(BillingError);
    expect(() => provider.verifyWebhook(payload, signStripeWebhook(payload, "wrong", timestamp), now)).toThrowError(/verification failed/);
    expect(() => provider.verifyWebhook(payload, signStripeWebhook(payload, stripeConfig.stripeWebhookSecret, timestamp - 1000), now)).toThrowError(
      /tolerance/,
    );
    expect(() => provider.verifyWebhook(payload, "nonsense", now)).toThrowError(/Malformed/);
    expect(() => provider.verifyWebhook(payload, undefined, now)).toThrowError(/Missing/);
    const noSecret = new StripeBillingProvider({ ...stripeConfig, stripeWebhookSecret: "" });
    expect(() => noSecret.verifyWebhook(payload, good, now)).toThrowError(/not configured/);
  });
});
