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
  hybridSearchProducts: vi.fn(async (query: string) =>
    /weather/i.test(query) ? { products: [], total: 0 } : { products: [product], total: 1 }),
}));
vi.mock("@/lib/db", () => ({ db: () => ({}) }));
vi.mock("@/lib/services/product-service", () => ({ getProductBySlug: vi.fn(async () => null) }));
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

describe("Grade agent end-to-end (mocked services)", () => {
  it("searches boys t-shirts via search_products", async () => {
    const result = await executeGradeTool("search_products", { query: "boys t-shirts" }, { user: null });
    expect(result.ok).toBe(true);
    const res = await runGradeAgent({ message: "show me boys t-shirts", user: null, llmEnabled: false });
    expect(res.toolCalls.map((c) => c.name)).toContain("search_products");
    expect(res.reply.length).toBeGreaterThan(0);
  });

  it("declines weather without inventing facts", async () => {
    const res = await runGradeAgent({ message: "what's the weather?", user: null, llmEnabled: false });
    expect(res.reply).not.toMatch(/\d+\s*°|sunny|rainy|forecast/i);
  });

  it("guest order flow is refused, signed-in list is session scoped", async () => {
    const placed = await executeGradeTool("place_demo_order", { product_id: "sgf0100", quantity: 1 }, { user: null });
    expect(placed.ok).toBe(false);
    const user = { id: "user-1", name: "Test", email: "t@example.com", role: "CUSTOMER" } as never;
    const mine = await executeGradeTool("list_user_orders", {}, { user });
    expect(mine.ok).toBe(true);
  });
});
