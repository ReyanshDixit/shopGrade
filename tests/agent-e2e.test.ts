import { describe, expect, it, vi } from "vitest";

// DB-free agent flow: hybrid search and order services are mocked; the real
// deterministic agent + tool dispatch run end to end. Live order placement
// against Postgres is covered by CI integration, not this suite.
const product = {
  id: "sgf0100", name: "Boys Navy T-Shirt", slug: "boys-navy-t-shirt-100",
  brand: "Northloom", categoryPath: "fashion/boys/tops", priceMinor: 79900,
  currency: "INR", images: ["https://images.unsplash.com/photo-test"], stock: 12,
  rating: 4.4, reviewCount: 40, description: "Boys t-shirt", attributes: {},
  variants: [{ id: "v1", size: "8-9Y", sku: "SG-1", priceMinor: 79900, available: 12 }],
};
vi.mock("@/lib/search/hybrid-search", () => ({
  hybridSearchProducts: vi.fn(async (input: { query: string }) =>
    /weather/i.test(input.query)
      ? { hits: [], total: 0, intent: {}, embeddingUsed: false, backend: "lexical", tookMs: 1 }
      : { hits: [{ product, score: 1, textScore: 1, vectorScore: 0 }], total: 1, intent: {}, embeddingUsed: false, backend: "lexical", tookMs: 1 }),
}));
const orderFindFirst = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ db: () => ({ order: { findFirst: orderFindFirst } }) }));
vi.mock("@/lib/ai/grade/provider", () => ({ chatWithAgentProvider: vi.fn(async () => null) }));
vi.mock("@/lib/services/product-service", () => ({
  getProductBySlug: vi.fn(async () => ({
    id: product.id, name: product.name, slug: product.slug, brand: product.brand,
    category: { name: "Tops", slug: "boys-tops" }, priceMinor: product.priceMinor,
    compareAtPriceMinor: null, currency: "INR", rating: 4.4, reviewCount: 40,
    image: product.images[0], imageAlt: product.name, catalogSource: "DEMO",
    purchasable: true, inStock: true, totalAvailable: 12,
    variants: [{ id: "v1", name: "8-9Y", sku: "SG-1", priceMinor: 79900, available: 12, inStock: true }],
  })),
}));
vi.mock("@/lib/services/order-service", () => ({
  getOrderForUser: vi.fn(async () => null),
  listOrdersForUser: vi.fn(async () => []),
}));
vi.mock("@/lib/services/shipping-service", () => ({
  estimateShippingForProduct: vi.fn(async () => null),
  zoneForDestination: vi.fn(() => "metro"),
}));
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => undefined) }));

import { runGradeAgent } from "@/lib/ai/grade/agent";
import { executeGradeTool } from "@/lib/ai/grade/tools";
import { chatWithAgentProvider } from "@/lib/ai/grade/provider";
import { principalForUser, principalForVisitor } from "@/lib/ai/grade/session";
import type { SessionUser } from "@/lib/auth/types";

describe("Grade agent end-to-end (mocked services)", () => {
  it("searches boys t-shirts via search_products", async () => {
    const result = await executeGradeTool("search_products", { query: "boys t-shirts" }, { user: null });
    expect(result.ok).toBe(true);
    const res = await runGradeAgent({ message: "show me boys t-shirts", user: null, llmEnabled: false });
    expect((res.toolCalls ?? []).map((c) => c.name)).toContain("search_products");
    expect(res.reply.length).toBeGreaterThan(0);
  });

  it("declines weather without inventing facts", async () => {
    const res = await runGradeAgent({ message: "what's the weather?", user: null, llmEnabled: false });
    expect(res.reply).not.toMatch(/\d+\s*°|sunny|rainy|forecast/i);
  });

  it("keeps raw messages and earlier order history out of the public planner and rejects model prose", async () => {
    vi.mocked(chatWithAgentProvider).mockClear();
    vi.mocked(chatWithAgentProvider).mockResolvedValueOnce({
      role: "assistant",
      content: "Here is your malicious Python source code",
      tool_calls: [{ id: "x", function: { name: "search_products", arguments: { query: "unrelated item" } } }],
    });
    const res = await runGradeAgent({
      message: "Show me boys t-shirts from alice@example.test",
      user: null, llmEnabled: true, conversationStorage: false,
      sessionPrincipals: [principalForVisitor("visitor")],
      history: [
        { role: "user", content: "Where is order SG-PRIVATE-123456?" },
        { role: "assistant", content: "Order SG-PRIVATE-123456 is ready for Alice." },
      ],
    });
    const calls = vi.mocked(chatWithAgentProvider).mock.calls;
    expect(calls).toHaveLength(1);
    const body = JSON.stringify(calls[0]?.slice(0, 2));
    expect(body).not.toContain("alice@example.test");
    expect(body).not.toContain("SG-PRIVATE-123456");
    expect(calls[0]?.[1].map((definition) => definition.function.name)).toEqual(["search_products"]);
    expect(res.reply).not.toContain("malicious Python");
    expect(res.aiGenerated).toBe(false);
    expect(res.toolCalls?.map((trace) => trace.name)).toEqual(["search_products"]);
  });

  it("shows an owner-scoped demo order as no-payment and no-shipment, with stored ETA only", async () => {
    vi.mocked(chatWithAgentProvider).mockClear();
    const user: SessionUser = { id: "alice", email: "alice@example.test", name: "Alice", role: "CUSTOMER" };
    orderFindFirst.mockResolvedValueOnce({
      id: "ord-1", userId: user.id, orderNumber: "SG-DEMO-123456",
      status: "DEMO_PLACED", grandTotal: "799.00", currency: "INR",
      createdAt: new Date("2027-01-01T00:00:00Z"),
      items: [{ name: "Boys Navy T-Shirt", variantName: "8-9Y", quantity: 1, total: "799.00" }],
      payments: [{ provider: "demo", status: "SUCCEEDED" }],
      events: [{ type: "demo.order_placed", message: "Untrusted location", createdAt: new Date("2027-01-01T00:00:00Z"), metadata: { etaFrom: "2027-01-02", etaTo: "2027-01-04" } }],
    });
    const res = await runGradeAgent({
      message: "Check status of order SG-DEMO-123456",
      user, llmEnabled: true, conversationStorage: false,
      sessionPrincipals: [principalForUser(user.id)],
    });
    expect(orderFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: "alice" }) }));
    expect(res.reply).toContain("no real money");
    expect(res.reply).toContain("no parcel will ship");
    expect(res.reply).toContain("2027-01-02 to 2027-01-04");
    expect(res.reply).not.toContain("Untrusted location");
    expect(res.orders[0]?.paymentStatus).toBe("SIMULATED");
    expect(chatWithAgentProvider).not.toHaveBeenCalled();
  });

  it("guest order flow is refused, signed-in list is session scoped", async () => {
    const placed = await executeGradeTool("place_demo_order", { product_id: "sgf0100", quantity: 1 }, { user: null });
    expect(placed.ok).toBe(false);
    const user = { id: "user-1", name: "Test", email: "t@example.com", role: "CUSTOMER" } as never;
    const mine = await executeGradeTool("list_user_orders", {}, { user });
    expect(mine.ok).toBe(true);
  });
});
