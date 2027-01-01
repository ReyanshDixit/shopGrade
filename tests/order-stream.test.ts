import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { unauthorized, notFound } from "@/lib/errors";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  getSessionUser: vi.fn(),
  getOrderForUser: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({
  requireUser: mocks.requireUser,
  getSessionUser: mocks.getSessionUser,
}));
vi.mock("@/lib/services/order-service", () => ({
  getOrderForUser: mocks.getOrderForUser,
}));
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: vi.fn() }));

import { GET } from "@/app/api/orders/[id]/stream/route";

const request = (signal?: AbortSignal) =>
  new Request("http://localhost:3000/api/orders/order-1/stream", { signal }) as NextRequest;
const params = { params: Promise.resolve({ id: "order-1" }) };
const owner = { id: "user-1" };
const order = {
  id: "order-1", orderNumber: "SG-ORDER", status: "DEMO_PLACED",
  shippingMinor: 7900, totalMinor: 19700, currency: "INR",
  events: [], demoDeliveryWindow: { etaFrom: "2027-01-02", etaTo: "2027-01-03" },
  email: "private@example.invalid", shippingAddress: { line1: "private" },
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireUser.mockResolvedValue(owner);
  mocks.getSessionUser.mockResolvedValue(owner);
  mocks.getOrderForUser.mockResolvedValue(order);
});
afterEach(() => { vi.useRealTimers(); });

it("returns no-store 401 before any order lookup", async () => {
  mocks.requireUser.mockRejectedValue(unauthorized());
  const response = await GET(request(), params);
  expect(response.status).toBe(401);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(mocks.getOrderForUser).not.toHaveBeenCalled();
});

it("uses only the signed-in owner and returns no-store 404 for foreign orders", async () => {
  mocks.getOrderForUser.mockRejectedValue(notFound("Order not found"));
  const response = await GET(request(), params);
  expect(response.status).toBe(404);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(mocks.getOrderForUser).toHaveBeenCalledWith("user-1", "order-1");
});

it("emits one minimal terminal demo event without private account fields", async () => {
  const response = await GET(request(), params);
  expect(response.status).toBe(200);
  const content = await response.text();
  expect(content).toContain('"status":"DEMO_PLACED"');
  expect(content).not.toContain("private");
  expect(mocks.getOrderForUser).toHaveBeenCalledOnce();
});

it("stops nonterminal polling as soon as the session user no longer matches", async () => {
  vi.useFakeTimers();
  mocks.getOrderForUser.mockResolvedValue({ ...order, status: "PROCESSING" });
  mocks.getSessionUser.mockResolvedValue({ id: "user-2" });
  const response = await GET(request(), params);
  const reader = response.body?.getReader();
  expect(reader).toBeDefined();
  expect((await reader!.read()).done).toBe(false);
  await vi.advanceTimersByTimeAsync(3000);
  expect((await reader!.read()).done).toBe(true);
  expect(mocks.getOrderForUser).toHaveBeenCalledOnce();
});
