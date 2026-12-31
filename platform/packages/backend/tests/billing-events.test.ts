import { describe, expect, it, vi } from "vitest";
import { applyBillingEvent } from "../src/app";
import { StripeBillingProvider, signStripeWebhook, type BillingEvent } from "../src/billing";
import { MemoryRepository } from "../src/memory-repo";
import { createTestClient, testConfig } from "./helpers";

function newWorkspace(repo: MemoryRepository, id: string) {
  return repo.createWorkspace({
    id,
    name: "Billing workspace",
    plan: "free",
    createdAt: "2026-12-01T00:00:00.000Z",
    billingCustomerId: null,
    stripeSubscriptionId: null,
    whiteLabelName: null,
  });
}

describe("billing webhook event ledger", () => {
  it("mutates a workspace only once when the same event id is applied twice", async () => {
    const repo = new MemoryRepository();
    const workspace = await newWorkspace(repo, "ws_billing_idem_1");
    const updateSpy = vi.spyOn(repo, "updateWorkspace");
    const event: BillingEvent = {
      type: "checkout.completed",
      eventId: "evt_checkout_1",
      workspaceId: workspace.id,
      customerId: "cus_1",
      subscriptionId: "sub_1",
      plan: "pro",
    };
    const now = Date.UTC(2026, 11, 10, 8, 0, 0);

    const first = await applyBillingEvent(repo, event, now);
    expect(first).toMatchObject({ applied: true, duplicate: false, workspaceId: workspace.id, plan: "pro" });
    expect(updateSpy).toHaveBeenCalledTimes(1);

    const second = await applyBillingEvent(repo, event, now + 5_000);
    expect(second).toMatchObject({ applied: false, duplicate: true, workspaceId: workspace.id, plan: "pro" });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect((await repo.getWorkspace(workspace.id))?.plan).toBe("pro");
    expect(await repo.getBillingEvent("stripe", "evt_checkout_1")).toMatchObject({
      provider: "stripe",
      eventId: "evt_checkout_1",
      eventType: "checkout.completed",
      workspaceId: workspace.id,
      plan: "pro",
      status: "processed",
    });
  });

  it("deduplicates subscription events separately by event id", async () => {
    const repo = new MemoryRepository();
    const workspace = await newWorkspace(repo, "ws_billing_idem_2");
    const subscriptionEvent: BillingEvent = {
      type: "subscription.changed",
      eventId: "evt_sub_1",
      workspaceId: workspace.id,
      customerId: "cus_2",
      subscriptionId: "sub_2",
      plan: "agency",
      active: true,
      status: "active",
    };
    const first = await applyBillingEvent(repo, subscriptionEvent);
    expect(first).toMatchObject({ applied: true, duplicate: false, plan: "agency" });
    const second = await applyBillingEvent(repo, subscriptionEvent);
    expect(second).toMatchObject({ applied: false, duplicate: true, plan: "agency" });

    // A later, distinct event with a new id is still applied (e.g. cancellation).
    const cancelEvent: BillingEvent = {
      type: "subscription.changed",
      eventId: "evt_sub_2",
      workspaceId: workspace.id,
      customerId: "cus_2",
      subscriptionId: "sub_2",
      plan: "agency",
      active: false,
      status: "canceled",
    };
    const cancelled = await applyBillingEvent(repo, cancelEvent);
    expect(cancelled).toMatchObject({ applied: true, duplicate: false, plan: "free" });
    expect((await repo.getWorkspace(workspace.id))?.plan).toBe("free");
  });

  it("releases a failed claim so the provider retry can apply the event", async () => {
    const repo = new MemoryRepository();
    const workspace = await newWorkspace(repo, "ws_billing_retry_1");
    const updateSpy = vi.spyOn(repo, "updateWorkspace").mockRejectedValueOnce(new Error("database unavailable"));
    const event: BillingEvent = {
      type: "checkout.completed",
      eventId: "evt_retry_1",
      workspaceId: workspace.id,
      customerId: "cus_3",
      subscriptionId: "sub_3",
      plan: "pro",
    };

    await expect(applyBillingEvent(repo, event)).rejects.toThrowError("database unavailable");
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(await repo.getBillingEvent("stripe", "evt_retry_1")).toBeNull();

    const retry = await applyBillingEvent(repo, event);
    expect(retry).toMatchObject({ applied: true, duplicate: false, plan: "pro" });
    expect(await repo.getBillingEvent("stripe", "evt_retry_1")).toMatchObject({ status: "processed", plan: "pro" });
  });

  it("records an ignored claim when the event references no known workspace", async () => {
    const repo = new MemoryRepository();
    const event: BillingEvent = {
      type: "checkout.completed",
      eventId: "evt_orphan_1",
      workspaceId: "ws_missing_999",
      customerId: null,
      subscriptionId: null,
      plan: "pro",
    };
    const result = await applyBillingEvent(repo, event);
    expect(result).toMatchObject({ applied: false, duplicate: false });
    expect(await repo.getBillingEvent("stripe", "evt_orphan_1")).toMatchObject({
      status: "ignored",
      workspaceId: "ws_missing_999",
      plan: null,
    });
    const replay = await applyBillingEvent(repo, event);
    expect(replay).toMatchObject({ applied: false, duplicate: true });
  });

  it("ignores events without an event id without touching the ledger", async () => {
    const repo = new MemoryRepository();
    const workspace = await newWorkspace(repo, "ws_billing_noid_1");
    const event: BillingEvent = {
      type: "checkout.completed",
      eventId: null,
      workspaceId: workspace.id,
      customerId: null,
      subscriptionId: null,
      plan: "pro",
    };
    const first = await applyBillingEvent(repo, event);
    const second = await applyBillingEvent(repo, event);
    expect(first).toMatchObject({ applied: true, duplicate: false, plan: "pro" });
    expect(second).toMatchObject({ applied: true, duplicate: false, plan: "pro" });
    await expect(repo.getBillingEvent("stripe", "evt_missing")).resolves.toBeNull();
  });

  it("acknowledges duplicate Stripe webhook deliveries with 200 and does not reapply", async () => {
    const now = 1_800_000_000_000;
    const config = testConfig({
      BILLING_PROVIDER: "stripe",
      STRIPE_SECRET_KEY: "sk_test_abc",
      STRIPE_WEBHOOK_SECRET: "whsec_test",
      STRIPE_PRICE_PRO: "price_pro",
      STRIPE_PRICE_AGENCY: "price_agency",
    });
    const billing = new StripeBillingProvider(config.billing, { now: () => now });
    const repo = new MemoryRepository();
    const updateSpy = vi.spyOn(repo, "updateWorkspace");
    const { app, client } = await createTestClient({ config, billing, repo, now: () => now });
    const workspace = await client.workspace.ensure.mutate({ name: "Stripe idempotent" });

    const payload = JSON.stringify({
      id: "evt_webhook_duplicate_1",
      type: "checkout.session.completed",
      data: {
        object: {
          client_reference_id: workspace.id,
          customer: "cus_dup",
          subscription: "sub_dup",
          metadata: { plan: "pro" },
        },
      },
    });
    const signature = signStripeWebhook(payload, "whsec_test", Math.floor(now / 1000));
    const send = () =>
      app.inject({
        method: "POST",
        url: "/api/billing/webhook",
        headers: { "content-type": "application/json", "stripe-signature": signature },
        payload,
      });

    const first = await send();
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({
      received: true,
      type: "checkout.completed",
      applied: true,
      duplicate: false,
      workspaceId: workspace.id,
      plan: "pro",
    });

    const second = await send();
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({
      received: true,
      type: "checkout.completed",
      applied: false,
      duplicate: true,
      workspaceId: workspace.id,
      plan: "pro",
    });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect((await client.workspace.usage.query({ workspaceId: workspace.id })).plan).toBe("pro");

    // A distinct event id still applies (e.g. subscription cancellation).
    const cancelPayload = JSON.stringify({
      id: "evt_webhook_cancel_1",
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_dup", customer: "cus_dup", status: "canceled", metadata: { workspace_id: workspace.id } } },
    });
    const cancelSignature = signStripeWebhook(cancelPayload, "whsec_test", Math.floor(now / 1000));
    const cancel = await app.inject({
      method: "POST",
      url: "/api/billing/webhook",
      headers: { "content-type": "application/json", "stripe-signature": cancelSignature },
      payload: cancelPayload,
    });
    expect(cancel.statusCode).toBe(200);
    expect(cancel.json()).toMatchObject({ applied: true, duplicate: false, workspaceId: workspace.id, plan: "free" });
    expect(updateSpy).toHaveBeenCalledTimes(2);
    await app.close();
  });
});
