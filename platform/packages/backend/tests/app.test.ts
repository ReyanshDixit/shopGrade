import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { StripeBillingProvider, signStripeWebhook } from "../src/billing";
import { MemoryRepository } from "../src/memory-repo";
import { createNoopTelemetry } from "../src/telemetry";
import { createTestClient, makeReport, testConfig } from "./helpers";

function todayPeriod(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 7);
}

describe("ShopGrade backend", () => {
  it("serves health and tRPC health.ping", async () => {
    const { app, client } = await createTestClient();
    const health = await app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ ok: true, repository: "memory", billing: "mock" });
    const ping = await client.health.ping.query();
    expect(ping).toMatchObject({ ok: true, billingProvider: "mock", aiConfigured: false, repository: "memory" });
    await app.close();
  });

  it("ensures workspaces idempotently and validates ids", async () => {
    const { app, client } = await createTestClient();
    const first = await client.workspace.ensure.mutate({ name: "Moss & Co." });
    expect(first.plan).toBe("free");
    expect(first.id).toMatch(/^ws_/);
    const again = await client.workspace.ensure.mutate({ workspaceId: first.id, name: "Ignored rename" });
    expect(again.name).toBe("Moss & Co.");
    const explicit = await client.workspace.ensure.mutate({ workspaceId: "ws_client_fixed_1", name: "Client workspace" });
    expect(explicit.id).toBe("ws_client_fixed_1");
    const usage = await client.workspace.usage.query({ workspaceId: first.id });
    expect(usage).toMatchObject({ plan: "free", auditsUsed: 0, auditsLimit: 5, aiReviewsLimit: 5 });
    await expect(client.workspace.usage.query({ workspaceId: "ws_missing_123" })).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await app.close();
  });

  it("records audits, redacts URLs, counts unique reports and paginates", async () => {
    const now = Date.UTC(2026, 11, 10, 8, 0, 0);
    const { app, client } = await createTestClient({ now: () => now });
    const workspace = await client.workspace.ensure.mutate({ name: "Moss & Co." });
    const report = makeReport("aud_first_001");
    const recorded = await client.audits.record.mutate({ workspaceId: workspace.id, report, label: "Homepage" });
    expect(recorded.counted).toBe(true);
    expect(recorded.audit.report.url).toBe("https://test-store.example/products/tote");
    expect(recorded.usage.auditsUsed).toBe(1);
    expect(recorded.usage.auditsRemaining).toBe(4);

    const duplicate = await client.audits.record.mutate({ workspaceId: workspace.id, report, label: "Homepage v2" });
    expect(duplicate.counted).toBe(false);
    expect(duplicate.audit.label).toBe("Homepage v2");
    expect(duplicate.usage.auditsUsed).toBe(1);

    await client.audits.record.mutate({ workspaceId: workspace.id, report: makeReport("aud_second_002") });
    const list = await client.audits.list.query({ workspaceId: workspace.id, limit: 10 });
    expect(list.total).toBe(2);
    expect(list.audits).toHaveLength(2);
    expect(list.audits[0]).toMatchObject({ workspaceId: workspace.id, shared: false, mode: "live" });
    const fetched = await client.audits.get.query({ workspaceId: workspace.id, id: "aud_first_001" });
    expect(fetched?.report.id).toBe("aud_first_001");

    const removed = await client.audits.remove.mutate({ workspaceId: workspace.id, id: "aud_second_002" });
    expect(removed.ok).toBe(true);
    expect((await client.audits.list.query({ workspaceId: workspace.id })).total).toBe(1);
    await app.close();
  });

  it("enforces the free monthly audit limit and resets usage in the next period", async () => {
    let now = Date.UTC(2026, 11, 20, 8, 0, 0);
    const { app, client } = await createTestClient({ now: () => now });
    const workspace = await client.workspace.ensure.mutate({ name: "Limited" });
    for (let index = 0; index < 5; index += 1) {
      const result = await client.audits.record.mutate({
        workspaceId: workspace.id,
        report: makeReport(`aud_limit_${index}`),
      });
      expect(result.usage.auditsUsed).toBe(index + 1);
    }
    await expect(
      client.audits.record.mutate({ workspaceId: workspace.id, report: makeReport("aud_limit_overflow") }),
    ).rejects.toMatchObject({ data: { code: "TOO_MANY_REQUESTS" } });
    now = Date.UTC(2027, 0, 2, 8, 0, 0);
    const nextMonth = await client.audits.record.mutate({
      workspaceId: workspace.id,
      report: makeReport("aud_next_month"),
    });
    expect(nextMonth.counted).toBe(true);
    expect(nextMonth.usage.period).toBe("2027-01");
    expect(nextMonth.usage.auditsUsed).toBe(1);
    await app.close();
  });

  it("creates, resolves and rotates share links with plan-based expiry", async () => {
    let now = Date.UTC(2026, 11, 10, 8, 0, 0);
    const { app, client } = await createTestClient({ now: () => now });
    const workspace = await client.workspace.ensure.mutate({ name: "Sharing" });
    const report = makeReport("aud_share_001");
    await client.audits.record.mutate({ workspaceId: workspace.id, report });
    const share = await client.audits.share.mutate({ workspaceId: workspace.id, id: report.id });
    expect(share.token).toMatch(/^shr_/);
    expect(share.rotated).toBe(false);
    expect(new Date(share.expiresAt ?? 0).getTime() - now).toBe(30 * 86_400_000);

    const same = await client.audits.share.mutate({ workspaceId: workspace.id, id: report.id });
    expect(same.token).toBe(share.token);

    const publicResponse = await app.inject({ method: "GET", url: `/api/reports/${share.token}` });
    expect(publicResponse.statusCode).toBe(200);
    expect(publicResponse.json()).toMatchObject({
      report: { id: report.id, url: "https://test-store.example/products/tote" },
      whiteLabelName: null,
    });
    const viaTrpc = await client.share.get.query({ token: share.token });
    expect(viaTrpc.report.id).toBe(report.id);

    const rotated = await client.audits.share.mutate({ workspaceId: workspace.id, id: report.id, rotate: true });
    expect(rotated.token).not.toBe(share.token);
    expect((await app.inject({ method: "GET", url: `/api/reports/${share.token}` })).statusCode).toBe(404);

    now += 31 * 86_400_000;
    expect((await app.inject({ method: "GET", url: `/api/reports/${rotated.token}` })).statusCode).toBe(404);
    await expect(client.share.get.query({ token: rotated.token })).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    expect((await app.inject({ method: "GET", url: "/api/reports/not-a-token" })).statusCode).toBe(404);
    await app.close();
  });

  it("manages workspace annotations scoped to reports and removes them with the report", async () => {
    const repo = new MemoryRepository();
    const { app, client } = await createTestClient({ repo });
    const workspace = await client.workspace.ensure.mutate({ name: "Annotate" });
    const report = makeReport("aud_annot_001");
    await client.audits.record.mutate({ workspaceId: workspace.id, report });
    const created = await client.annotations.create.mutate({
      workspaceId: workspace.id,
      auditId: report.id,
      checkId: "seo.title",
      author: "Reyansh",
      body: "Client wants the brand name first in the title tag.",
    });
    expect(created).toMatchObject({ checkId: "seo.title", resolved: false, author: "Reyansh" });
    const updated = await client.annotations.update.mutate({
      workspaceId: workspace.id,
      auditId: report.id,
      id: created.id,
      resolved: true,
      body: "Done in theme.liquid on staging.",
    });
    expect(updated.resolved).toBe(true);
    const list = await client.annotations.list.query({ workspaceId: workspace.id, auditId: report.id });
    expect(list.annotations).toHaveLength(1);
    const deleted = await client.annotations.remove.mutate({ workspaceId: workspace.id, auditId: report.id, id: created.id });
    expect(deleted.ok).toBe(true);
    expect((await client.annotations.list.query({ workspaceId: workspace.id, auditId: report.id })).annotations).toHaveLength(0);
    await expect(
      client.annotations.create.mutate({
        workspaceId: workspace.id,
        auditId: "aud_missing_404",
        author: "Reyansh",
        body: "Should fail",
      }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });

    const kept = await client.annotations.create.mutate({
      workspaceId: workspace.id,
      auditId: report.id,
      author: "Reyansh",
      body: "Remove this along with the report.",
    });
    expect(kept.id).toBeTruthy();
    const share = await client.audits.share.mutate({ workspaceId: workspace.id, id: report.id });
    const removed = await client.audits.remove.mutate({ workspaceId: workspace.id, id: report.id });
    expect(removed.ok).toBe(true);
    expect(await repo.listAnnotations(workspace.id, report.id)).toHaveLength(0);
    await expect(client.share.get.query({ token: share.token })).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await app.close();
  });

  it("enforces explicit consent and usage limits for AI review, then attaches the result", async () => {
    const aiFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const requestBody = JSON.parse(String(init?.body)) as { model: string; messages: Array<{ content: string }> };
      expect(url).toBe("http://ollama.local/api/chat");
      expect(requestBody.model).toBe("llama3.1:8b");
      expect(requestBody.messages[1]?.content).toContain("test-store.example/products/tote");
      expect(requestBody.messages[0]?.content).toContain("senior Shopify storefront auditor");
      const userContent = requestBody.messages[1]?.content ?? "{}";
      expect(userContent).not.toContain("secret@example.com");
      return new Response(JSON.stringify({ message: { content: "Opening paragraph.\n\nTop priorities\n1. Keep LCP fast." } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const { app, client } = await createTestClient({
      config: testConfig({ AI_PROVIDER: "ollama", AI_ENDPOINT: "http://ollama.local", AI_MODEL: "llama3.1:8b" }),
      fetchImpl: aiFetch as unknown as typeof fetch,
      now: () => Date.UTC(2026, 11, 10, 8, 0, 0),
    });
    const workspace = await client.workspace.ensure.mutate({ name: "AI reviewer" });
    const report = makeReport("aud_ai_001");
    await client.audits.record.mutate({ workspaceId: workspace.id, report });

    await expect(
      client.ai.review.mutate({ workspaceId: workspace.id, report, auditId: report.id, aiConsent: false }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    expect(aiFetch).not.toHaveBeenCalled();

    const result = await client.ai.review.mutate({
      workspaceId: workspace.id,
      report,
      auditId: report.id,
      aiConsent: true,
    });
    expect(result.attached).toBe(true);
    expect(result.review.text).toContain("Top priorities");
    expect(result.review.provider).toBe("ollama");
    expect(result.review.promptVersion).toBe("2026-12-ai-review-v1");
    expect(result.usage.aiReviewsUsed).toBe(1);
    expect(aiFetch).toHaveBeenCalledTimes(1);
    const stored = await client.audits.get.query({ workspaceId: workspace.id, id: report.id });
    expect(stored?.report.aiReview?.text).toContain("Top priorities");

    for (let index = 0; index < 4; index += 1) {
      await client.ai.review.mutate({ workspaceId: workspace.id, report, aiConsent: true });
    }
    await expect(
      client.ai.review.mutate({ workspaceId: workspace.id, report, aiConsent: true }),
    ).rejects.toMatchObject({ data: { code: "TOO_MANY_REQUESTS" } });
    await app.close();
  });

  it("returns clear tRPC errors when AI is disabled or upstream fails", async () => {
    const disabled = await createTestClient();
    const workspace = await disabled.client.workspace.ensure.mutate({ name: "No AI" });
    const report = makeReport("aud_ai_002");
    await expect(
      disabled.client.ai.review.mutate({ workspaceId: workspace.id, report, aiConsent: true }),
    ).rejects.toMatchObject({ data: { code: "PRECONDITION_FAILED" } });
    await disabled.app.close();

    const failing = await createTestClient({
      config: testConfig({ AI_PROVIDER: "openai", AI_ENDPOINT: "http://ai.local/v1", AI_MODEL: "gpt-test" }),
      fetchImpl: (async () => new Response("upstream exploded", { status: 500 })) as typeof fetch,
    });
    const ws2 = await failing.client.workspace.ensure.mutate({ name: "Failing AI" });
    await expect(
      failing.client.ai.review.mutate({ workspaceId: ws2.id, report, aiConsent: true }),
    ).rejects.toMatchObject({ data: { code: "BAD_GATEWAY" } });
    const usage = await failing.client.workspace.usage.query({ workspaceId: ws2.id });
    expect(usage.aiReviewsUsed).toBe(0);
    await failing.app.close();
  });

  it("supports mock checkout, plan upgrades, agency white-label rules and portal links", async () => {
    const { app, client } = await createTestClient();
    const workspace = await client.workspace.ensure.mutate({ name: "Growing store" });
    const plans = await client.billing.plans.query();
    expect(plans.provider).toBe("mock");
    expect(plans.plans.map((plan) => plan.id)).toEqual(["free", "pro", "agency"]);
    expect(plans.plans.map((plan) => plan.auditLimitPerMonth)).toEqual([5, 100, 1000]);

    const checkout = await client.billing.checkout.mutate({ workspaceId: workspace.id, plan: "agency" });
    expect(checkout).toMatchObject({ provider: "mock", plan: "agency", mode: "mock" });
    expect(checkout.url).toContain("billing=mock&plan=agency");

    await expect(
      client.workspace.rename.mutate({ workspaceId: workspace.id, whiteLabelName: "Moss & Co." }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });

    const upgrade = await app.inject({
      method: "POST",
      url: "/api/billing/mock-upgrade",
      payload: { workspaceId: workspace.id, plan: "agency" },
    });
    expect(upgrade.statusCode).toBe(200);
    expect(upgrade.json().workspace.plan).toBe("agency");
    const renamed = await client.workspace.rename.mutate({
      workspaceId: workspace.id,
      whiteLabelName: "Moss & Co. Commerce",
    });
    expect(renamed.whiteLabelName).toBe("Moss & Co. Commerce");
    const usage = await client.workspace.usage.query({ workspaceId: workspace.id });
    expect(usage).toMatchObject({ plan: "agency", auditsLimit: 1000, aiReviewsLimit: 500 });

    const portal = await client.billing.portal.mutate({ workspaceId: workspace.id });
    expect(portal.url).toContain("billing=portal-mock");

    const report = makeReport("aud_agency_001");
    await client.audits.record.mutate({ workspaceId: workspace.id, report });
    const share = await client.audits.share.mutate({ workspaceId: workspace.id, id: report.id });
    expect(new Date(share.expiresAt ?? 0).getTime() - Date.now()).toBeGreaterThan(300 * 86_400_000);
    const publicReport = await app.inject({ method: "GET", url: `/api/reports/${share.token}` });
    expect(publicReport.json().whiteLabelName).toBe("Moss & Co. Commerce");
    await app.close();
  });

  it("applies signed Stripe webhooks and disables mock upgrade endpoints in stripe mode", async () => {
    const now = 1_800_000_000_000;
    const config = testConfig({
      BILLING_PROVIDER: "stripe",
      STRIPE_SECRET_KEY: "sk_test_abc",
      STRIPE_WEBHOOK_SECRET: "whsec_test",
      STRIPE_PRICE_PRO: "price_pro",
      STRIPE_PRICE_AGENCY: "price_agency",
    });
    const stripeFetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const billing = new StripeBillingProvider(config.billing, {
      fetchImpl: stripeFetch as unknown as typeof fetch,
      now: () => now,
    });
    const { app, client } = await createTestClient({ config, billing, now: () => now });
    const workspace = await client.workspace.ensure.mutate({ name: "Stripe workspace" });
    const checkout = await client.billing.checkout.mutate({ workspaceId: workspace.id, plan: "pro" });
    expect(checkout.url).toBe("https://checkout.stripe.com/c/pay/cs_1");
    expect(stripeFetch).toHaveBeenCalledTimes(1);

    const blocked = await app.inject({
      method: "POST",
      url: "/api/billing/mock-upgrade",
      payload: { workspaceId: workspace.id, plan: "agency" },
    });
    expect(blocked.statusCode).toBe(403);

    const checkoutPayload = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { client_reference_id: workspace.id, customer: "cus_1", subscription: "sub_1", metadata: { plan: "pro" } } },
    });
    const signature = signStripeWebhook(checkoutPayload, "whsec_test", Math.floor(now / 1000));
    const webhook = await app.inject({
      method: "POST",
      url: "/api/billing/webhook",
      headers: { "content-type": "application/json", "stripe-signature": signature },
      payload: checkoutPayload,
    });
    expect(webhook.statusCode).toBe(200);
    expect(webhook.json()).toMatchObject({ received: true, applied: true, workspaceId: workspace.id, plan: "pro" });
    expect((await client.workspace.usage.query({ workspaceId: workspace.id })).auditsLimit).toBe(100);

    const badWebhook = await app.inject({
      method: "POST",
      url: "/api/billing/webhook",
      headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=deadbeef" },
      payload: checkoutPayload,
    });
    expect(badWebhook.statusCode).toBe(400);
    await app.close();
  });

  it("validates JSON and 404 responses with the standard error shape", async () => {
    const { app } = await createTestClient();
    const invalid = await app.inject({
      method: "POST",
      url: "/api/fetch-store",
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe("INVALID_JSON");
    const missing = await app.inject({ method: "GET", url: "/api/nope" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    const empty = await app.inject({ method: "POST", url: "/api/fetch-store", payload: {} });
    expect(empty.statusCode).toBe(400);
    expect(empty.json().error.code).toBe("INVALID_URL");
    await app.close();
  });

  it("proxies storefront HTML through /api/fetch-store and blocks loopback unless explicitly allowed", async () => {
    let htmlHits = 0;
    const store = http.createServer((request, response) => {
      htmlHits += 1;
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><html><head><title>Mock storefront</title></head><body><h1>Mock</h1></body></html>");
    });
    await new Promise<void>((resolve) => store.listen(0, "127.0.0.1", resolve));
    const port = (store.address() as AddressInfo).port;
    try {
      const blocked = await createTestClient();
      const blockedResponse = await blocked.app.inject({
        method: "POST",
        url: "/api/fetch-store",
        payload: { url: `http://127.0.0.1:${port}/` },
      });
      expect(blockedResponse.statusCode).toBe(403);
      expect(["BLOCKED_ADDRESS", "BLOCKED_PORT"]).toContain(blockedResponse.json().error.code);
      expect(htmlHits).toBe(0);
      await blocked.app.close();

      const allowed = await createTestClient({ config: testConfig({ ALLOW_PRIVATE_PROXY: "true" }) });
      const ok = await allowed.app.inject({
        method: "POST",
        url: "/api/fetch-store",
        payload: { url: `http://127.0.0.1:${port}/products/tote?utm_source=test` },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toMatchObject({ status: 200, bytes: expect.any(Number), redirects: 0 });
      expect(ok.json().html).toContain("Mock storefront");
      expect(ok.json().headers["content-type"]).toContain("text/html");
      expect(htmlHits).toBe(1);
      const cors = await allowed.app.inject({
        method: "OPTIONS",
        url: "/api/fetch-store",
        headers: { origin: "http://localhost:5173", "access-control-request-method": "POST" },
      });
      expect(cors.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
      const disallowedCors = await allowed.app.inject({
        method: "OPTIONS",
        url: "/api/fetch-store",
        headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
      });
      expect(disallowedCors.headers["access-control-allow-origin"]).toBeUndefined();
      await allowed.app.close();
    } finally {
      await new Promise<void>((resolve) => store.close(() => resolve()));
    }
  });

  it("records only allowlisted anonymous analytics labels and rejects unknown events", async () => {
    const telemetry = createNoopTelemetry("test");
    const add = vi.spyOn(telemetry.productEvents, "add");
    const { app } = await createTestClient({ telemetry });

    const accepted = await app.inject({
      method: "POST",
      url: "/api/analytics/events",
      payload: {
        event: "audit_completed",
        mode: "live",
        grade: "A",
        provider: "ollama",
        url: "https://store.example/secret?email=shopper@example.com",
        workspaceId: "ws_private",
      },
    });
    expect(accepted.statusCode).toBe(202);
    expect(accepted.json()).toEqual({ ok: true });
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith(1, { event: "audit_completed", mode: "live", grade: "A", provider: "ollama" });

    const filtered = await app.inject({
      method: "POST",
      url: "/api/analytics/events",
      payload: { event: "share_created", mode: "not-a-mode", grade: "Z", provider: "evil", url: "https://x.example/" },
    });
    expect(filtered.statusCode).toBe(202);
    expect(add).toHaveBeenLastCalledWith(1, { event: "share_created" });

    const rejected = await app.inject({
      method: "POST",
      url: "/api/analytics/events",
      payload: { event: "page_view", url: "https://store.example/" },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toMatchObject({ error: { code: "INVALID_EVENT" } });
    expect(add).toHaveBeenCalledTimes(2);
    await app.close();
  });

  it("uses the provided clock for period boundaries", () => {
    expect(todayPeriod(Date.UTC(2026, 11, 31, 23, 59, 59))).toBe("2026-12");
  });
});
