import { createHash } from "node:crypto";
import { createTRPCClient, httpLink } from "@trpc/client";
import type { FastifyInstance } from "fastify";
import { describe, expect, it } from "vitest";
import { MemoryRepository } from "../src/memory-repo";
import type { AppRouter } from "../src/router";
import { createTestClient, trpcFetch } from "./helpers";

function authedClient(app: FastifyInstance, apiKey: string) {
  const baseFetch = trpcFetch(app);
  const fetchWithKey = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers as HeadersInit | undefined);
    headers.set("x-api-key", apiKey);
    return baseFetch(input, { ...init, headers });
  }) as typeof fetch;
  return createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: "http://localhost/trpc",
        fetch: fetchWithKey,
      }),
    ],
  });
}

describe("workspace members and seats", () => {
  it("lists, adds and removes members with role validation and seat limits", async () => {
    const now = Date.UTC(2026, 11, 10, 8, 0, 0);
    const { app, client } = await createTestClient({ now: () => now });
    const workspace = await client.workspace.ensure.mutate({ name: "Team workspace" });

    const empty = await client.workspace.members.list.query({ workspaceId: workspace.id });
    expect(empty).toEqual({ members: [], seats: 1, used: 0 });

    const owner = await client.workspace.members.add.mutate({
      workspaceId: workspace.id,
      email: "Owner@Example.com",
      name: "Avery",
      role: "owner",
    });
    expect(owner).toMatchObject({
      workspaceId: workspace.id,
      email: "owner@example.com",
      name: "Avery",
      role: "owner",
      createdAt: new Date(now).toISOString(),
    });
    expect(owner.id).toMatch(/^mem_/);

    // Duplicate emails are compared case-insensitively.
    await expect(
      client.workspace.members.add.mutate({ workspaceId: workspace.id, email: "OWNER@example.com", role: "member" }),
    ).rejects.toMatchObject({ data: { code: "CONFLICT" } });

    // Free plan has 1 seat.
    await expect(
      client.workspace.members.add.mutate({ workspaceId: workspace.id, email: "second@example.com", role: "admin" }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" }, message: expect.stringContaining("seat limit") });

    // Invalid role and email are rejected by input validation.
    await expect(
      client.workspace.members.add.mutate({
        workspaceId: workspace.id,
        email: "valid@example.com",
        role: "superadmin" as never,
      }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    await expect(
      client.workspace.members.add.mutate({ workspaceId: workspace.id, email: "not-an-email" }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });

    // Upgrade to Pro (3 seats) via the mock billing endpoint.
    const upgrade = await app.inject({
      method: "POST",
      url: "/api/billing/mock-upgrade",
      payload: { workspaceId: workspace.id, plan: "pro" },
    });
    expect(upgrade.statusCode).toBe(200);

    const admin = await client.workspace.members.add.mutate({
      workspaceId: workspace.id,
      email: "admin@example.com",
      role: "admin",
    });
    const member = await client.workspace.members.add.mutate({
      workspaceId: workspace.id,
      email: "member@example.com",
      role: "member",
    });
    expect(member.role).toBe("member");
    const full = await client.workspace.members.list.query({ workspaceId: workspace.id });
    expect(full.used).toBe(3);
    expect(full.seats).toBe(3);
    expect(full.members.map((entry) => entry.role).sort()).toEqual(["admin", "member", "owner"]);

    await expect(
      client.workspace.members.add.mutate({ workspaceId: workspace.id, email: "fourth@example.com" }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" }, message: expect.stringContaining("seat limit") });

    // The only owner cannot be removed while other members remain.
    await expect(
      client.workspace.members.remove.mutate({ workspaceId: workspace.id, id: owner.id }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" }, message: expect.stringContaining("last owner") });

    // Removing an admin works and frees a seat; a second owner can then be added.
    expect(await client.workspace.members.remove.mutate({ workspaceId: workspace.id, id: admin.id })).toEqual({ ok: true });
    const secondOwner = await client.workspace.members.add.mutate({
      workspaceId: workspace.id,
      email: "owner2@example.com",
      role: "owner",
    });
    expect(await client.workspace.members.remove.mutate({ workspaceId: workspace.id, id: owner.id })).toEqual({ ok: true });
    // Now secondOwner is the only owner.
    await expect(
      client.workspace.members.remove.mutate({ workspaceId: workspace.id, id: secondOwner.id }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" }, message: expect.stringContaining("last owner") });

    await expect(
      client.workspace.members.remove.mutate({ workspaceId: workspace.id, id: "mem_missing_404" }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await expect(
      client.workspace.members.list.query({ workspaceId: "ws_missing_123" }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await app.close();
  });

  it("prevents removing the last member of a workspace", async () => {
    const { app, client } = await createTestClient();
    const workspace = await client.workspace.ensure.mutate({ name: "Solo workspace" });
    const solo = await client.workspace.members.add.mutate({
      workspaceId: workspace.id,
      email: "solo@example.com",
      role: "member",
    });
    await expect(
      client.workspace.members.remove.mutate({ workspaceId: workspace.id, id: solo.id }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" }, message: expect.stringContaining("last member") });
    const listed = await client.workspace.members.list.query({ workspaceId: workspace.id });
    expect(listed.members).toHaveLength(1);
    await app.close();
  });
});

describe("workspace API keys", () => {
  it("creates a raw sgk_ key once, stores only its SHA-256 hash, lists metadata and revokes it", async () => {
    const now = Date.UTC(2026, 11, 10, 8, 0, 0);
    const repo = new MemoryRepository();
    const { app, client } = await createTestClient({ repo, now: () => now });
    const workspace = await client.workspace.ensure.mutate({ name: "API workspace" });

    const created = await client.workspace.apiKeys.create.mutate({
      workspaceId: workspace.id,
      name: "CI pipeline",
    });
    expect(created.key).toMatch(/^sgk_[A-Za-z0-9_-]{16,120}$/);
    expect(created.apiKey).toMatchObject({
      workspaceId: workspace.id,
      name: "CI pipeline",
      scopes: ["read", "write"],
      createdBy: null,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date(now).toISOString(),
    });
    expect(created.apiKey.prefix).toBe(created.key.slice(0, 12));
    expect(created.apiKey).not.toHaveProperty("keyHash");
    expect(JSON.stringify(created.apiKey)).not.toContain(created.key);

    const stored = await repo.listApiKeys(workspace.id);
    expect(stored).toHaveLength(1);
    const expectedHash = createHash("sha256").update(created.key, "utf8").digest("hex");
    expect(stored[0]?.keyHash).toBe(expectedHash);
    expect(stored[0]?.keyHash).not.toBe(created.key);

    const listed = await client.workspace.apiKeys.list.query({ workspaceId: workspace.id });
    expect(listed.apiKeys).toHaveLength(1);
    expect(listed.apiKeys[0]).not.toHaveProperty("keyHash");
    expect(JSON.stringify(listed)).not.toContain(created.key);
    expect(JSON.stringify(listed)).not.toContain(expectedHash);

    // Invalid and empty scope lists are rejected.
    await expect(
      client.workspace.apiKeys.create.mutate({
        workspaceId: workspace.id,
        name: "Bad scopes",
        scopes: ["root"] as never,
      }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    await expect(
      client.workspace.apiKeys.create.mutate({ workspaceId: workspace.id, name: "Empty scopes", scopes: [] }),
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });

    const revoked = await client.workspace.apiKeys.revoke.mutate({
      workspaceId: workspace.id,
      id: created.apiKey.id,
    });
    expect(revoked.apiKey.revokedAt).toBe(new Date(now).toISOString());
    expect(revoked.apiKey).not.toHaveProperty("keyHash");

    // Revoking again is idempotent and keeps the original timestamp.
    const again = await client.workspace.apiKeys.revoke.mutate({
      workspaceId: workspace.id,
      id: created.apiKey.id,
    });
    expect(again.apiKey.revokedAt).toBe(new Date(now).toISOString());

    await expect(
      client.workspace.apiKeys.revoke.mutate({ workspaceId: workspace.id, id: "key_missing_404" }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await expect(
      client.workspace.apiKeys.list.query({ workspaceId: "ws_missing_123" }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await app.close();
  });

  it("authorizes workspace-scoped tRPC calls with x-api-key and rejects workspace or scope mismatches", async () => {
    const now = Date.UTC(2026, 11, 10, 8, 0, 0);
    const repo = new MemoryRepository();
    const { app, client } = await createTestClient({ repo, now: () => now });
    const workspaceA = await client.workspace.ensure.mutate({ name: "Workspace A" });
    const workspaceB = await client.workspace.ensure.mutate({ name: "Workspace B" });

    const readWriteKey = await client.workspace.apiKeys.create.mutate({
      workspaceId: workspaceA.id,
      name: "Read/write",
    });
    const authedA = authedClient(app, readWriteKey.key);

    // Matching workspace with the required read scope succeeds.
    const usage = await authedA.workspace.usage.query({ workspaceId: workspaceA.id });
    expect(usage.workspace.id).toBe(workspaceA.id);
    const keysAfterUse = await client.workspace.apiKeys.list.query({ workspaceId: workspaceA.id });
    expect(keysAfterUse.apiKeys[0]?.lastUsedAt).toBe(new Date(now).toISOString());

    // A read/write key from workspace A cannot target workspace B.
    await expect(authedA.workspace.usage.query({ workspaceId: workspaceB.id })).rejects.toMatchObject({
      data: { code: "FORBIDDEN" },
    });

    // Read/write is not enough for admin procedures.
    await expect(authedA.workspace.rename.mutate({ workspaceId: workspaceA.id, name: "Renamed" })).rejects.toMatchObject({
      data: { code: "FORBIDDEN" },
    });
    await expect(
      authedA.workspace.apiKeys.create.mutate({ workspaceId: workspaceA.id, name: "Should fail" }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await expect(authedA.workspace.apiKeys.list.query({ workspaceId: workspaceA.id })).rejects.toMatchObject({
      data: { code: "FORBIDDEN" },
    });

    // Invalid/malformed keys are rejected at the HTTP layer with 401.
    const invalid = await app.inject({
      method: "GET",
      url: "/trpc/health.ping",
      headers: { "x-api-key": "not-a-valid-key" },
    });
    expect(invalid.statusCode).toBe(401);
    expect(invalid.json()).toMatchObject({ error: { code: "INVALID_API_KEY" } });

    // Admin + read key can rename and list keys, but cannot write audits.
    const adminKey = await client.workspace.apiKeys.create.mutate({
      workspaceId: workspaceA.id,
      name: "Admin key",
      scopes: ["read", "admin"],
    });
    const authedAdmin = authedClient(app, adminKey.key);
    const renamed = await authedAdmin.workspace.rename.mutate({ workspaceId: workspaceA.id, name: "Renamed A" });
    expect(renamed.name).toBe("Renamed A");
    const adminKeyList = await authedAdmin.workspace.apiKeys.list.query({ workspaceId: workspaceA.id });
    expect(adminKeyList.apiKeys.every((entry) => !("keyHash" in entry))).toBe(true);
    await expect(
      authedAdmin.audits.list.query({ workspaceId: workspaceA.id }),
    ).resolves.toEqual({ audits: [], total: 0 });
    const writeDenied = await app.inject({
      method: "POST",
      url: "/trpc/annotations.create",
      headers: { "content-type": "application/json", "x-api-key": adminKey.key },
      payload: { workspaceId: workspaceA.id, auditId: "aud_missing_404", author: "A", body: "B" },
    });
    expect(writeDenied.statusCode).toBe(403);
    expect(writeDenied.json()).toMatchObject({ error: { message: expect.stringContaining('"write" scope') } });

    // Billing-scoped key can open checkout for its own workspace only.
    const billingKey = await client.workspace.apiKeys.create.mutate({
      workspaceId: workspaceA.id,
      name: "Billing key",
      scopes: ["billing"],
    });
    const authedBilling = authedClient(app, billingKey.key);
    const checkout = await authedBilling.billing.checkout.mutate({ workspaceId: workspaceA.id, plan: "pro" });
    expect(checkout).toMatchObject({ provider: "mock", plan: "pro" });
    await expect(authedBilling.billing.checkout.mutate({ workspaceId: workspaceB.id, plan: "pro" })).rejects.toMatchObject({
      data: { code: "FORBIDDEN" },
    });
    await expect(authedBilling.workspace.usage.query({ workspaceId: workspaceA.id })).rejects.toMatchObject({
      data: { code: "FORBIDDEN" },
    });

    // workspace.ensure with an API key must explicitly target the key's workspace.
    await expect(authedA.workspace.ensure.mutate({ name: "No workspace id" })).rejects.toMatchObject({
      data: { code: "FORBIDDEN" },
    });

    // Public non-workspace procedures remain callable with a key present.
    await expect(authedA.billing.plans.query()).resolves.toMatchObject({ provider: "mock" });

    // Revoked keys stop working immediately.
    await client.workspace.apiKeys.revoke.mutate({ workspaceId: workspaceA.id, id: readWriteKey.apiKey.id });
    const revoked = await app.inject({
      method: "GET",
      url: "/trpc/health.ping",
      headers: { "x-api-key": readWriteKey.key },
    });
    expect(revoked.statusCode).toBe(401);
    expect(revoked.json()).toMatchObject({ error: { code: "INVALID_API_KEY" } });

    // Legacy workspace-id capability (no key) still works alongside keys.
    const legacy = await client.workspace.usage.query({ workspaceId: workspaceB.id });
    expect(legacy.workspace.id).toBe(workspaceB.id);
    await app.close();
  });
});
