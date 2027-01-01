import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/lib/auth/types";
import { resetEnvCache } from "@/lib/env";
import { calculateTotals } from "@/lib/money";

const mocks = vi.hoisted(() => ({
  product: vi.fn(), address: vi.fn(), order: vi.fn(), transaction: vi.fn(),
  queryRaw: vi.fn(), create: vi.fn(), item: vi.fn(), event: vi.fn(), shipping: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: () => ({
  product: { findFirst: mocks.product },
  address: { findFirst: mocks.address },
  order: { findFirst: mocks.order },
  $transaction: mocks.transaction,
}) }));
vi.mock("@/lib/services/order-service", () => ({
  minorToDecimal: (minor: number) => minor / 100,
  getOrderForUser: vi.fn(),
  listOrdersForUser: vi.fn(),
}));
vi.mock("@/lib/services/shipping-service", () => ({
  estimateShippingForProduct: mocks.shipping,
  zoneForDestination: vi.fn(() => "metro"),
}));

import { estimateShippingTool, placeDemoOrderTool } from "@/lib/ai/grade/tools";
import { runGradeAgent } from "@/lib/ai/grade/agent";
import { createConversationToken, principalForUser } from "@/lib/ai/grade/session";

const user: SessionUser = { id: "alice", name: "Alice", email: "alice@example.test", role: "CUSTOMER" };
const product = {
  id: "sgc123456789abc", slug: "demo-shoe", name: "Demo shoe", status: "ACTIVE", catalogSource: "DEMO", currency: "INR",
  variants: [{ id: "variant-1", name: "M", sku: "DEMO-1", price: "799", stock: 8, reserved: 0, isActive: true }],
};
const requestKey = "a".repeat(64);
const input = { productId: product.id, quantity: 1, user, requestKey };
const estimate = {
  productId: product.id, productName: product.name, quantity: 1, unitPriceMinor: 79_900,
  zone: "metro", zoneName: "Metro cities", shippingMinor: 4_900, totalMinor: 84_800,
  minDays: 1, maxDays: 2, etaFrom: "2027-01-02", etaTo: "2027-01-03",
  freeShipping: false, freeShippingThresholdMinor: 99_900, currency: "INR",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("PAYMENTS_DEMO_MODE", "true");
  resetEnvCache();
  mocks.product.mockResolvedValue(product);
  mocks.address.mockResolvedValue(null);
  mocks.order.mockResolvedValue(null);
  mocks.shipping.mockResolvedValue(estimate);
  mocks.queryRaw.mockResolvedValueOnce([{ id: product.id }]).mockResolvedValueOnce([{ id: "variant-1", stock: 7 }]);
  mocks.create.mockImplementation(async (args) => ({ id: "order-1", orderNumber: args.data.orderNumber, createdAt: new Date("2027-01-01T00:00:00Z") }));
  mocks.transaction.mockImplementation(async (callback) => callback({
    $queryRaw: mocks.queryRaw, order: { create: mocks.create }, orderItem: { create: mocks.item }, orderEvent: { create: mocks.event },
  }));
});
afterEach(() => { vi.unstubAllEnvs(); resetEnvCache(); });

describe("Grade demo order eligibility, replay and checkout pricing", () => {
  it.each(["UNVERIFIED", "SUPPLIER"])("rejects %s inventory before any transaction", async (catalogSource) => {
    mocks.product.mockResolvedValue({ ...product, catalogSource });
    await expect(placeDemoOrderTool(input)).rejects.toThrow("Demo product not found");
    expect(mocks.product).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: "ACTIVE", catalogSource: "DEMO" }) }));
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejects disabled demo mode before a database lookup", async () => {
    vi.stubEnv("PAYMENTS_DEMO_MODE", "false");
    resetEnvCache();
    await expect(placeDemoOrderTool(input)).rejects.toThrow("Demo ordering is disabled");
    expect(mocks.product).not.toHaveBeenCalled();
  });

  it("locks current active demo product and updates only its active variant", async () => {
    await placeDemoOrderTool(input);
    const lock = String(mocks.queryRaw.mock.calls[0]?.[0]);
    const update = String(mocks.queryRaw.mock.calls[1]?.[0]);
    expect(lock).toContain("FOR UPDATE");
    expect(lock).toContain('"catalogSource" = \'DEMO\'');
    expect(lock).toContain('"status" = \'ACTIVE\'');
    expect(update).toContain('"productId" =');
    expect(update).toContain('"isActive" = TRUE');
    expect(update).toContain('"stock" - "reserved" >=');
  });

  it("fails closed when the selected product is no longer eligible at lock time", async () => {
    mocks.queryRaw.mockReset().mockResolvedValueOnce([]);
    await expect(placeDemoOrderTool(input)).rejects.toThrow("Demo product is no longer eligible");
    expect(mocks.queryRaw).toHaveBeenCalledTimes(1);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("uses a canonical product/quantity/effective postcode reference for replay and identical checkout totals", async () => {
    const result = await placeDemoOrderTool(input);
    const totals = calculateTotals([{ unitPriceMinor: 79_900, quantity: 1 }]);
    expect(result).toMatchObject({ shippingMinor: totals.shippingMinor, taxMinor: totals.taxMinor, totalMinor: totals.totalMinor });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      shippingTotal: totals.shippingMinor / 100, taxTotal: totals.taxMinor / 100, grandTotal: totals.totalMinor / 100,
    }) }));
    mocks.order.mockResolvedValueOnce({ id: "order-1" });
    await expect(placeDemoOrderTool({ ...input, productId: product.slug, address: { postalCode: "560001" } })).rejects.toThrow("already submitted");
    expect(mocks.order.mock.calls[0]?.[0].where.orderNumber).toBe(mocks.order.mock.calls[1]?.[0].where.orderNumber);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(await estimateShippingTool({ productId: product.id, destination: "Delhi" })).toMatchObject({
      shippingMinor: totals.shippingMinor, taxMinor: totals.taxMinor, totalMinor: totals.totalMinor,
    });
  });

  it("deduplicates equivalent confirmation wording on the actual agent path", async () => {
    const principal = principalForUser(user.id);
    const conversationId = createConversationToken(principal).conversationId;
    const run = (message: string) => runGradeAgent({
      message, user, conversationId, sessionPrincipals: [principal], conversationStorage: false, llmEnabled: false,
    });
    const first = await run("confirm demo order for sgc123456789abc qty 1.");
    expect(first.intent).toBe("order_placed");
    expect(first.orders).toHaveLength(1);
    mocks.order.mockResolvedValueOnce({ id: "order-1" });
    const replay = await run("Please place a demo order for demo-shoe quantity 01 to 560001");
    expect(replay.reply).toContain("already submitted");
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.order.mock.calls[0]?.[0].where.orderNumber).toBe(mocks.order.mock.calls[1]?.[0].where.orderNumber);
  });

  it("uses the same free-shipping boundary at ₹999", async () => {
    mocks.shipping.mockResolvedValueOnce({ ...estimate, unitPriceMinor: 99_900, shippingMinor: 12_900 });
    const result = await estimateShippingTool({ productId: product.id, destination: "Remote" });
    expect(result).toMatchObject({ shippingMinor: 0, freeShipping: true, taxMinor: 17_982, totalMinor: 117_882 });
  });
});
