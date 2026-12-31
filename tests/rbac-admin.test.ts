import { describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ role: "CUSTOMER" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "token" }) }),
  headers: async () => new Map(),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), forbidden: vi.fn() }));
vi.mock("@/lib/auth/tokens", () => ({ verifyAccessToken: async () => ({ id: "u1" }) }));
vi.mock("@/lib/db", () => ({
  db: () => ({
    user: {
      findUnique: async () => ({
        id: "u1", email: "c@example.com", name: "Customer",
        role: session.role, isActive: true,
      }),
    },
  }),
}));

import { requireRole } from "@/lib/auth/session";
import { ApiError, forbidden } from "@/lib/errors";

describe("admin RBAC (requireRole guard used by /api/admin/*)", () => {
  it("customer receives 403", async () => {
    session.role = "CUSTOMER";
    await expect(requireRole(["ADMIN"])).rejects.toMatchObject({ status: 403 });
    await expect(requireRole(["ADMIN", "SELLER"])).rejects.toBeInstanceOf(ApiError);
  });

  it("admin passes", async () => {
    session.role = "ADMIN";
    await expect(requireRole(["ADMIN"])).resolves.toMatchObject({ id: "u1", role: "ADMIN" });
  });

  it("forbidden error is HTTP 403", () => {
    expect(forbidden().status).toBe(403);
  });
});
