import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { SlidingWindowRateLimiter } from "../src/rate-limit";
import { createTestClient, testConfig } from "./helpers";

describe("SlidingWindowRateLimiter", () => {
  it("allows requests up to the limit and reports Retry-After when denied", () => {
    let now = 1_000_000;
    const limiter = new SlidingWindowRateLimiter(() => now);
    const first = limiter.check("route:ip:1.2.3.4", 2, 10_000);
    expect(first).toMatchObject({ allowed: true, limit: 2, remaining: 1, retryAfterSeconds: 0 });
    const second = limiter.check("route:ip:1.2.3.4", 2, 10_000);
    expect(second).toMatchObject({ allowed: true, remaining: 0 });
    now += 4_000;
    const denied = limiter.check("route:ip:1.2.3.4", 2, 10_000);
    expect(denied.allowed).toBe(false);
    expect(denied.remaining).toBe(0);
    expect(denied.resetAt).toBe(1_010_000);
    expect(denied.retryAfterSeconds).toBe(6);
  });

  it("slides the window as old hits expire and isolates keys", () => {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter(() => now);
    expect(limiter.check("a", 2, 1_000).allowed).toBe(true);
    now = 500;
    expect(limiter.check("a", 2, 1_000).allowed).toBe(true);
    expect(limiter.check("a", 2, 1_000).allowed).toBe(false);
    expect(limiter.check("b", 2, 1_000).allowed).toBe(true);
    now = 1_000;
    // First hit at t=0 has expired (cutoff=0); one hit remains, so a new request fits.
    const allowedAgain = limiter.check("a", 2, 1_000);
    expect(allowedAgain.allowed).toBe(true);
    expect(allowedAgain.remaining).toBe(0);
    now = 1_499;
    // Hits at t=500 and t=1_000 are both still strictly inside the window at t=1_499.
    expect(limiter.check("a", 2, 1_000).allowed).toBe(false);
    now = 1_500;
    // At t=1_500 the t=500 hit expires (cutoff=500), so the caller is allowed again.
    expect(limiter.check("a", 2, 1_000).allowed).toBe(true);
    limiter.reset("a");
    expect(limiter.check("a", 2, 1_000).allowed).toBe(true);
    limiter.reset();
    expect(limiter.size()).toBe(0);
  });

  it("does not count rejected requests as hits", () => {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter(() => now);
    limiter.check("k", 1, 1_000);
    for (let index = 0; index < 5; index += 1) {
      expect(limiter.check("k", 1, 1_000).allowed).toBe(false);
      now += 100;
    }
    // At t=500 the original hit is still active; at t=1000 it expires and the caller is allowed.
    expect(limiter.check("k", 1, 1_000).allowed).toBe(false);
    now = 1_000;
    expect(limiter.check("k", 1, 1_000).allowed).toBe(true);
  });

  it("sweeps idle keys so memory stays bounded", () => {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter(() => now);
    for (let index = 0; index < 1024; index += 1) {
      limiter.check(`ip:${index}`, 5, 1_000);
    }
    now = 5_000;
    // The 2048th operation triggers the periodic sweep, dropping all expired keys.
    for (let index = 0; index < 1024; index += 1) {
      limiter.check("fresh", 5, 1_000);
    }
    expect(limiter.size()).toBe(1);
  });
});

describe("rate limit configuration", () => {
  it("uses safe defaults and clamps env overrides", () => {
    const defaults = loadConfig({});
    expect(defaults.rateLimit).toEqual({
      enabled: true,
      windowMs: 60_000,
      limits: { trpc: 300, fetchStore: 30, billingWebhook: 120 },
    });

    const configured = loadConfig({
      RATE_LIMIT_ENABLED: "false",
      RATE_LIMIT_WINDOW_MS: "100",
      RATE_LIMIT_TRPC_MAX: "9999999",
      RATE_LIMIT_FETCH_STORE_MAX: "0",
      RATE_LIMIT_WEBHOOK_MAX: "42",
    });
    expect(configured.rateLimit.enabled).toBe(false);
    expect(configured.rateLimit.windowMs).toBe(1_000);
    expect(configured.rateLimit.limits).toEqual({ trpc: 100_000, fetchStore: 1, billingWebhook: 42 });

    const invalid = loadConfig({ RATE_LIMIT_ENABLED: "maybe", RATE_LIMIT_TRPC_MAX: "abc" });
    expect(invalid.rateLimit.enabled).toBe(true);
    expect(invalid.rateLimit.limits.trpc).toBe(300);
  });
});

describe("HTTP rate limiting", () => {
  it("returns 429 with Retry-After and a structured error on /trpc, then recovers after the window", async () => {
    let now = 1_000_000;
    const config = testConfig({ RATE_LIMIT_TRPC_MAX: "2", RATE_LIMIT_WINDOW_MS: "1000" });
    const { app } = await createTestClient({ config, now: () => now });
    const ping = () =>
      app.inject({ method: "GET", url: "/trpc/health.ping", headers: { "x-forwarded-for": "203.0.113.10" } });

    expect((await ping()).statusCode).toBe(200);
    expect((await ping()).statusCode).toBe(200);
    const denied = await ping();
    expect(denied.statusCode).toBe(429);
    expect(denied.headers["retry-after"]).toBe("1");
    expect(denied.json()).toEqual({
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Retry in 1 second(s).",
        retryAfterSeconds: 1,
      },
    });
    // A different client IP has its own bucket.
    const otherIp = await app.inject({
      method: "GET",
      url: "/trpc/health.ping",
      headers: { "x-forwarded-for": "203.0.113.11" },
    });
    expect(otherIp.statusCode).toBe(200);

    now += 1_000;
    expect((await ping()).statusCode).toBe(200);
    await app.close();
  });

  it("limits /trpc per workspace across different client IPs", async () => {
    const config = testConfig({ RATE_LIMIT_TRPC_MAX: "2", RATE_LIMIT_WINDOW_MS: "60000" });
    const { app } = await createTestClient({ config, now: () => 2_000_000 });
    const ensure = (ip: string, workspaceId: string) =>
      app.inject({
        method: "POST",
        url: "/trpc/workspace.ensure",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        payload: { workspaceId, name: "Rate limited workspace" },
      });

    expect((await ensure("198.51.100.1", "ws_rate_workspace_1")).statusCode).toBe(200);
    expect((await ensure("198.51.100.1", "ws_rate_workspace_1")).statusCode).toBe(200);
    // Same workspace from a fresh IP is rejected by the workspace bucket.
    const blocked = await ensure("198.51.100.2", "ws_rate_workspace_1");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe("RATE_LIMITED");
    // A fresh workspace from the fresh IP still succeeds.
    expect((await ensure("198.51.100.2", "ws_rate_workspace_2")).statusCode).toBe(200);
    await app.close();
  });

  it("limits /api/fetch-store and /api/billing/webhook independently", async () => {
    const config = testConfig({
      RATE_LIMIT_FETCH_STORE_MAX: "1",
      RATE_LIMIT_WEBHOOK_MAX: "1",
      RATE_LIMIT_WINDOW_MS: "30000",
    });
    const { app } = await createTestClient({ config, now: () => 3_000_000 });

    const fetchStore = () =>
      app.inject({
        method: "POST",
        url: "/api/fetch-store",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.20" },
        payload: {},
      });
    expect((await fetchStore()).statusCode).toBe(400);
    const limitedFetch = await fetchStore();
    expect(limitedFetch.statusCode).toBe(429);
    expect(limitedFetch.headers["retry-after"]).toBe("30");
    expect(limitedFetch.json().error.code).toBe("RATE_LIMITED");

    const webhook = () =>
      app.inject({
        method: "POST",
        url: "/api/billing/webhook",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.20" },
        payload: { id: "evt_1", type: "invoice.created", data: { object: {} } },
      });
    // Mock billing returns WEBHOOK_UNSUPPORTED; the second request is stopped before the handler.
    expect((await webhook()).statusCode).toBe(400);
    const limitedWebhook = await webhook();
    expect(limitedWebhook.statusCode).toBe(429);
    expect(limitedWebhook.json().error.code).toBe("RATE_LIMITED");

    // fetch-store bucket exhaustion does not affect other routes on the same IP.
    const health = await app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);
    await app.close();
  });

  it("can be disabled through config", async () => {
    const config = testConfig({
      RATE_LIMIT_ENABLED: "false",
      RATE_LIMIT_TRPC_MAX: "1",
      RATE_LIMIT_FETCH_STORE_MAX: "1",
    });
    const { app } = await createTestClient({ config });
    for (let index = 0; index < 3; index += 1) {
      expect((await app.inject({ method: "GET", url: "/trpc/health.ping" })).statusCode).toBe(200);
      const response = await app.inject({
        method: "POST",
        url: "/api/fetch-store",
        headers: { "content-type": "application/json" },
        payload: {},
      });
      expect(response.statusCode).toBe(400);
    }
    await app.close();
  });
});
