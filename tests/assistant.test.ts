import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/lib/auth/types";
import {
  parseAssistantQuery,
  detectPolicyQuestion,
} from "@/lib/ai/query-parser";
import {
  evaluateCatalogProducts,
  searchCatalogForAssistant,
  type CatalogProductRow,
  type CatalogVariantRow,
} from "@/lib/ai/catalog-search";
import { resolveParsedQuery, runAssistant } from "@/lib/ai/assistant-service";
import {
  buildChatCompletionsUrl,
  validateGroundedReply,
} from "@/lib/ai/llm";

const mocks = vi.hoisted(() => ({
  productFindMany: vi.fn(),
  orderFindMany: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: () => ({
    product: { findMany: mocks.productFindMany },
    order: { findMany: mocks.orderFindMany },
  }),
}));

const VARIANT_STOCK: Record<string, Record<string, number>> = {
  "Man Short Sleeve Shirt": { S: 6, M: 4, L: 8, XL: 0 },
  "Blue & Black Check Shirt": { S: 2, M: 5, L: 0, XL: 3 },
  "Men Check Shirt": { S: 0, M: 0, L: 4, XL: 2 },
  "Gigabyte Aorus Men Tshirt": { S: 3, M: 2, L: 0, XL: 0 },
  "Man Plaid Shirt": { S: 1, M: 1, L: 1, XL: 1 },
};

function sizeVariants(slug: string, stocks: Record<string, number>): CatalogVariantRow[] {
  return Object.entries(stocks).map(([size, stock]) => ({
    id: `${slug}-${size.toLowerCase()}`,
    sku: `SKU-${slug}-${size}`,
    name: size,
    attributes: { Size: size, Fit: "Regular" },
    price: "0",
    stock,
    reserved: 0,
    isActive: true,
  }));
}

function product(overrides: Partial<CatalogProductRow> & { name: string; slug: string }): CatalogProductRow {
  const price = overrides.basePrice ?? "799.00";
  const variants = overrides.variants ?? sizeVariants(overrides.slug, VARIANT_STOCK[overrides.name] ?? { M: 4 });
  variants.forEach((variant) => {
    variant.price = variant.price === "0" ? price : variant.price;
  });
  return {
    id: overrides.id ?? `id-${overrides.slug}`,
    description: overrides.description ?? "Soft cotton shirt for everyday wear.",
    brand: overrides.brand ?? "Casual Comfort",
    currency: overrides.currency ?? "INR",
    rating: overrides.rating ?? "4.3",
    reviewCount: overrides.reviewCount ?? 1917,
    catalogSource: overrides.catalogSource ?? "DEMO",
    tags: overrides.tags ?? ["new"],
    category: overrides.category ?? { name: "Fashion", slug: "fashion" },
    images: overrides.images ?? [
      { url: `https://images.example/${overrides.slug}.jpg`, alt: overrides.name },
    ],
    basePrice: price,
    name: overrides.name,
    slug: overrides.slug,
    variants,
  };
}

const SHIRTS: CatalogProductRow[] = [
  product({
    name: "Man Short Sleeve Shirt",
    slug: "man-short-sleeve-shirt",
    brand: "Casual Comfort",
    basePrice: "799.00",
    rating: "4.3",
    reviewCount: 1917,
    tags: ["deal", "bestseller", "new"],
  }),
  product({
    name: "Blue & Black Check Shirt",
    slug: "blue-black-check-shirt",
    brand: "Fashion Trends",
    basePrice: "809.00",
    rating: "4.1",
    reviewCount: 1885,
    tags: [],
  }),
  product({
    name: "Men Check Shirt",
    slug: "men-check-shirt",
    brand: "Urban Chic",
    basePrice: "3889.00",
    rating: "4.0",
    reviewCount: 149,
    tags: ["deal"],
  }),
  product({
    name: "Gigabyte Aorus Men Tshirt",
    slug: "gigabyte-aorus-men-tshirt",
    brand: "Gigabyte",
    basePrice: "7579.00",
    rating: "4.0",
    reviewCount: 950,
    tags: ["deal"],
    description: "Gaming t-shirt with Aorus branding.",
  }),
  product({
    name: "Man Plaid Shirt",
    slug: "man-plaid-shirt",
    brand: "Classic Wear",
    basePrice: "6529.00",
    rating: "4.0",
    reviewCount: 11,
    tags: ["deal"],
  }),
  product({
    name: "Rivet Modern Sketch of Woman with T-Shirt Framed Wall Art",
    slug: "t-shirt-wall-art",
    brand: "Rivet",
    basePrice: "18019.00",
    rating: "4.2",
    reviewCount: 1410,
    tags: [],
    category: { name: "Home Decor", slug: "home-decor" },
    variants: [
      { id: "wall-art-default", sku: "WALL-1", name: "Default", attributes: {}, price: "18019.00", stock: 12, reserved: 0, isActive: true },
    ],
  }),
  product({
    name: "Unverified Vintage Shirt",
    slug: "unverified-vintage-shirt",
    brand: "Unknown",
    basePrice: "299.00",
    catalogSource: "UNVERIFIED",
  }),
  product({
    name: "Linen Shirt",
    slug: "linen-shirt",
    brand: "Casual Comfort",
    basePrice: "499.00",
    variants: sizeVariants("linen-shirt", { S: 0, M: 0, L: 0, XL: 0 }),
  }),
];

const CUSTOMER: SessionUser = {
  id: "user-1",
  email: "customer@example.com",
  name: "Asha Rao",
  role: "CUSTOMER",
};

const ORDER_ROWS = [
  {
    id: "order-1",
    userId: "user-1",
    orderNumber: "SG-ABC123-XY9999",
    status: "SHIPPED",
    currency: "INR",
    grandTotal: "1299.00",
    createdAt: new Date("2026-12-20T10:00:00.000Z"),
    items: [
      { name: "Man Short Sleeve Shirt", variantName: "M", quantity: 1, total: "799.00" },
    ],
    payments: [{ provider: "stripe", status: "SUCCEEDED" }],
  },
  {
    id: "order-2",
    userId: "user-1",
    orderNumber: "SG-DEF456-AA1111",
    status: "DELIVERED",
    currency: "INR",
    grandTotal: "499.00",
    createdAt: new Date("2026-12-01T08:00:00.000Z"),
    items: [{ name: "Linen Shirt", variantName: "L", quantity: 1, total: "499.00" }],
    payments: [{ provider: "cod", status: "PENDING" }],
  },
  {
    id: "order-other",
    userId: "user-2",
    orderNumber: "SG-OTHER1-ZZ0000",
    status: "PROCESSING",
    currency: "INR",
    grandTotal: "7579.00",
    createdAt: new Date("2026-12-25T10:00:00.000Z"),
    items: [{ name: "Gigabyte Aorus Men Tshirt", variantName: "M", quantity: 1, total: "7579.00" }],
    payments: [{ provider: "cod", status: "PENDING" }],
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.productFindMany.mockResolvedValue(SHIRTS);
  mocks.orderFindMany.mockImplementation(
    async (args: { where?: { userId?: string; orderNumber?: string } }) => {
      const where = args?.where ?? {};
      return ORDER_ROWS.filter(
        (order) =>
          (!where.userId || order.userId === where.userId) &&
          (!where.orderNumber || order.orderNumber === where.orderNumber),
      );
    },
  );
});

describe("assistant query parser", () => {
  it("parses a natural-language T-shirt request with size, budget and ranking hints", () => {
    const parsed = parseAssistantQuery(
      "Show me a T-shirt in size M under ₹800, best price with good reviews",
    );
    expect(parsed.baseIntent).toBe("product");
    expect(parsed.productType).toBe("t-shirt");
    expect(parsed.categorySlug).toBe("fashion");
    expect(parsed.searchQuery).toBe("shirt");
    expect(parsed.size).toBe("M");
    expect(parsed.maxPriceMinor).toBe(80000);
    expect(parsed.wantsCheapest).toBe(true);
    expect(parsed.wantsReviews).toBe(true);
  });

  it("parses Hinglish budget and size phrasing", () => {
    const parsed = parseAssistantQuery("mujhe medium size tshirt chahiye 1000 se kam");
    expect(parsed.baseIntent).toBe("product");
    expect(parsed.size).toBe("M");
    expect(parsed.productType).toBe("t-shirt");
    expect(parsed.maxPriceMinor).toBe(100000);
    expect(parsed.categorySlug).toBe("fashion");
  });

  it("routes policy questions instead of treating them as order lookups", () => {
    expect(parseAssistantQuery("How do I cancel my order?").baseIntent).toBe("policy");
    expect(parseAssistantQuery("Can I return a shirt after 7 days?").baseIntent).toBe("product");
    expect(
      parseAssistantQuery("Is there a return policy for a wrong size?").baseIntent,
    ).toBe("policy");
    expect(detectPolicyQuestion("Do you deliver to 411001?")).toBe(true);
    expect(detectPolicyQuestion("What is your refund timeline?")).toBe(true);
  });

  it("detects order status, order history and specific order numbers", () => {
    const latest = parseAssistantQuery("Where is my last order?");
    expect(latest.baseIntent).toBe("order");
    expect(latest.orderScope).toBe("latest");

    const history = parseAssistantQuery("Show my order history");
    expect(history.baseIntent).toBe("order");
    expect(history.orderScope).toBe("all");

    const specific = parseAssistantQuery("What is the status of order SG-ABC123-XY9999?");
    expect(specific.baseIntent).toBe("order");
    expect(specific.orderScope).toBe("specific");
    expect(specific.orderNumber).toBe("SG-ABC123-XY9999");
  });

  it("resolves short refinement follow-ups using conversation history", () => {
    const history = [
      { role: "user" as const, content: "Show me a T-shirt" },
      { role: "assistant" as const, content: "Here are some options." },
    ];
    const parsed = resolveParsedQuery("size L under ₹1000", history);
    expect(parsed.baseIntent).toBe("product");
    expect(parsed.size).toBe("L");
    expect(parsed.maxPriceMinor).toBe(100000);
    expect(parsed.categorySlug).toBe("fashion");
  });

  it("lets follow-ups override size and switch between cheapest and highest rated", () => {
    const history = [
      { role: "user" as const, content: "Show me a T-shirt in size M under ₹8,000, best price" },
      { role: "assistant" as const, content: "Here are some options." },
    ];
    const sizeL = resolveParsedQuery("Show size L instead", history);
    expect(sizeL.size).toBe("L");
    expect(sizeL.maxPriceMinor).toBe(800000);

    const rated = resolveParsedQuery("Show the highest rated options", history);
    expect(rated.wantsBestRated).toBe(true);
    expect(rated.wantsCheapest).toBe(false);
    expect(rated.productType).toBe("t-shirt");
    expect(rated.categorySlug).toBe("fashion");

    const cheaper = resolveParsedQuery("cheaper ones", [
      { role: "user", content: "Show me a shirt with good reviews" },
      { role: "assistant", content: "Options" },
    ]);
    expect(cheaper.wantsCheapest).toBe(true);
    expect(cheaper.wantsBestRated).toBe(false);
    expect(cheaper.searchQuery).toBe("shirt");

    const chained = resolveParsedQuery("Show the highest rated options", [
      { role: "user", content: "Show me a T-shirt in size M under ₹8,000, best price" },
      { role: "assistant", content: "Here are some options." },
      { role: "user", content: "Show size L instead" },
      { role: "assistant", content: "Here is size L." },
    ]);
    expect(chained.productType).toBe("t-shirt");
    expect(chained.categorySlug).toBe("fashion");
    expect(chained.size).toBe("L");
    expect(chained.maxPriceMinor).toBe(800000);
    expect(chained.wantsBestRated).toBe(true);
    expect(chained.wantsCheapest).toBe(false);
  });
});

describe("grounded catalog ranking", () => {
  it("returns only purchasable, in-stock exact T-shirt matches with size and review grounding", () => {
    const parsed = parseAssistantQuery("Show me a T-shirt in size M under ₹8000, best price");
    const result = evaluateCatalogProducts(SHIRTS, parsed);
    expect(result.products).toHaveLength(1);
    const match = result.products[0]!;
    expect(match.name).toBe("Gigabyte Aorus Men Tshirt");
    expect(match.priceMinor).toBe(757900);
    expect(match.rating).toBeCloseTo(4.0, 5);
    expect(match.reviewCount).toBe(950);
    expect(match.variant?.id).toBe("gigabyte-aorus-men-tshirt-m");
    expect(match.variant?.attributes.Size).toBe("M");
    expect(match.availableSizes).toEqual(["S", "M"]);
    expect(match.reasons).toContain("T-shirt match");
    expect(match.reasons.join(" ")).toContain("Size M in stock");
    expect(match.reasons.join(" ")).toContain("Rated 4.0/5 from 950 reviews");
    // Dress shirts are not substitutes, and home decor wall art, unverified
    // listings and out-of-stock items never leak in.
    expect(result.totalMatches).toBe(1);
    expect(result.products.map((item) => item.slug)).not.toContain("man-short-sleeve-shirt");
    expect(result.products.map((item) => item.slug)).not.toContain("t-shirt-wall-art");
    expect(result.products.map((item) => item.slug)).not.toContain("unverified-vintage-shirt");
    expect(result.products.map((item) => item.slug)).not.toContain("linen-shirt");
  });

  it("returns nothing strict for a T-shirt above the shopper's budget", () => {
    const parsed = parseAssistantQuery("Show me a T-shirt in size M under ₹800, best price");
    const result = evaluateCatalogProducts(SHIRTS, parsed);
    expect(result.products).toEqual([]);
    expect(result.totalMatches).toBe(0);
  });

  it("sorts cheapest first when the shopper asks for the best price", () => {
    const parsed = parseAssistantQuery("Show me the cheapest shirt");
    const result = evaluateCatalogProducts(SHIRTS, parsed);
    expect(result.products.map((item) => item.name)).toEqual([
      "Man Short Sleeve Shirt",
      "Blue & Black Check Shirt",
      "Men Check Shirt",
      "Man Plaid Shirt",
    ]);
    expect(result.products[0]!.reasons[0]).toBe("Lowest price in these results");
  });

  it("ranks by rating and review volume for best-rated requests", () => {
    const parsed = parseAssistantQuery("Show me the best rated shirt");
    const result = evaluateCatalogProducts(SHIRTS, parsed);
    expect(result.products[0]!.name).toBe("Man Short Sleeve Shirt");
  });

  it("prefers the exact T-shirt match when one is within budget", () => {
    const parsed = parseAssistantQuery("Show me a T-shirt under ₹8000");
    const result = evaluateCatalogProducts(SHIRTS, parsed);
    expect(result.products[0]!.name).toBe("Gigabyte Aorus Men Tshirt");
    expect(result.products[0]!.reasons[0]).toBe("T-shirt match");
  });

  it("filters by category and brand and excludes out-of-stock sizes", () => {
    const brandParsed = parseAssistantQuery("Show me a shirt from Gigabyte");
    const brandResult = evaluateCatalogProducts(SHIRTS, brandParsed);
    expect(brandResult.products.map((item) => item.name)).toEqual(["Gigabyte Aorus Men Tshirt"]);

    const sizeParsed = parseAssistantQuery("Show me a shirt in size XL under ₹900");
    const sizeResult = evaluateCatalogProducts(SHIRTS, sizeParsed);
    expect(sizeResult.products.map((item) => item.name)).toEqual([
      "Blue & Black Check Shirt",
    ]);
  });
});

describe("catalog relaxation", () => {
  it("relaxes the size constraint first when the requested size has no stock", async () => {
    const parsed = parseAssistantQuery("Show me a shirt in size XXL under ₹900");
    const result = await searchCatalogForAssistant(parsed);
    expect(result.relaxed.size).toBe(true);
    expect(result.relaxed.budget).toBeUndefined();
    expect(result.products.map((item) => item.name)).toContain("Man Short Sleeve Shirt");
  });

  it("relaxes the budget when no item fits inside it", async () => {
    const parsed = parseAssistantQuery("Show me a shirt in size M under ₹500");
    const result = await searchCatalogForAssistant(parsed);
    expect(result.relaxed.budget).toBe(true);
    expect(result.relaxed.size).toBeUndefined();
    expect(result.products[0]!.name).toBe("Man Short Sleeve Shirt");
    expect(result.products[0]!.variant?.attributes.Size).toBe("M");
  });
});

describe("assistant service", () => {
  it("answers a T-shirt request with grounded product cards, reply and add-to-bag action", async () => {
    const response = await runAssistant({
      message: "Show me a T-shirt in size M under ₹800 with best price and reviews",
      user: null,
    });
    expect(response.intent).toBe("product_search");
    expect(response.grounded).toBe(true);
    expect(response.aiGenerated).toBe(false);
    expect(response.products).toHaveLength(1);
    expect(response.products[0]!.variant?.id).toBe("gigabyte-aorus-men-tshirt-m");
    expect(response.reply).toContain("Gigabyte Aorus Men Tshirt");
    expect(response.reply).toContain("₹7,579");
    expect(response.reply).toContain("4.0/5");
    expect(response.reply).toContain("950 reviews");
    expect(response.filters).toMatchObject({
      size: "M",
      maxPriceMinor: 80000,
      wantsCheapest: true,
    });
    const addAction = response.actions.find((action) => action.type === "add_to_cart");
    expect(addAction).toMatchObject({
      variantId: "gigabyte-aorus-men-tshirt-m",
      productSlug: "gigabyte-aorus-men-tshirt",
      quantity: 1,
    });
    expect(addAction?.label).toContain("size M");
    expect(mocks.productFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "ACTIVE",
          category: { slug: "fashion" },
        }),
      }),
    );
  });

  it("relaxes the budget instead of substituting a dress shirt when no T-shirt fits", async () => {
    const response = await runAssistant({
      message: "Show me a T-shirt in size M under ₹800",
      user: null,
    });
    expect(response.intent).toBe("product_search");
    expect(response.relaxed?.budget).toBe(true);
    expect(response.relaxed?.size).toBeUndefined();
    expect(response.products).toHaveLength(1);
    expect(response.products[0]!.name).toBe("Gigabyte Aorus Men Tshirt");
    expect(response.products[0]!.variant?.id).toBe("gigabyte-aorus-men-tshirt-m");
    expect(response.reply).toContain("above it");
    expect(response.reply).toContain("₹7,579");
    expect(response.reply).toContain("Gigabyte Aorus Men Tshirt");
    expect(response.reply).toContain("size M selected");
  });

  it("explains when it relaxed a size or budget constraint", async () => {
    const response = await runAssistant({
      message: "Show me a shirt in size XXL under ₹900",
      user: null,
    });
    expect(response.relaxed?.size).toBe(true);
    expect(response.reply).toContain("Size XXL is not in stock");
    expect(response.products.length).toBeGreaterThan(0);
  });

  it("answers policy questions from the policy documents with citations", async () => {
    const response = await runAssistant({
      message: "How long does a refund take?",
      user: null,
    });
    expect(response.intent).toBe("policy");
    expect(response.grounded).toBe(true);
    expect(response.policies.length).toBeGreaterThan(0);
    expect(response.policies[0]!.slug).toBe("refund");
    expect(response.policies[0]!.href).toMatch(/^\/policies\/refund/);
    expect(response.reply.toLowerCase()).toContain("5–7 business days");
    expect(response.actions.some((action) => action.type === "open_policy")).toBe(true);
    expect(response.products).toEqual([]);
  });

  it("answers UPI and cancellation policy questions from the right documents", async () => {
    const upi = await runAssistant({ message: "Do you accept UPI payments?", user: null });
    expect(upi.policies[0]!.slug).toBe("payments");

    const cancel = await runAssistant({ message: "How do I cancel my order?", user: null });
    expect(cancel.intent).toBe("policy");
    expect(cancel.policies[0]!.slug).toBe("cancellation");
  });

  it("requires sign-in for order lookups and never queries orders without a session", async () => {
    const response = await runAssistant({ message: "Where is my last order?", user: null });
    expect(response.intent).toBe("order_status");
    expect(response.grounded).toBe(false);
    expect(response.orders).toEqual([]);
    expect(response.actions.some((action) => action.type === "login")).toBe(true);
    expect(mocks.orderFindMany).not.toHaveBeenCalled();
  });

  it("returns only the signed-in user's own orders", async () => {
    const response = await runAssistant({ message: "Where is my last order?", user: CUSTOMER });
    expect(response.intent).toBe("order_status");
    expect(response.grounded).toBe(true);
    expect(response.orders).toHaveLength(1);
    expect(response.orders[0]!.orderNumber).toBe("SG-ABC123-XY9999");
    expect(response.reply).toContain("SG-ABC123-XY9999");
    expect(response.reply).toContain("Shipped");
    expect(response.reply).not.toContain("SG-DEF456-AA1111");
    expect(mocks.orderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1" } }),
    );
  });

  it("does not reveal another customer's order when asked for its number", async () => {
    const response = await runAssistant({
      message: "What is the status of order SG-OTHER1-ZZ0000?",
      user: CUSTOMER,
    });
    expect(response.orders).toEqual([]);
    expect(response.reply).toContain("couldn't find order SG-OTHER1-ZZ0000");
    expect(response.reply).not.toContain("Processing");
    expect(mocks.orderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1", orderNumber: "SG-OTHER1-ZZ0000" },
      }),
    );
  });

  it("lists order history only for the signed-in user", async () => {
    const response = await runAssistant({ message: "Show my order history", user: CUSTOMER });
    expect(response.intent).toBe("order_history");
    expect(response.orders.map((order) => order.orderNumber)).toEqual([
      "SG-ABC123-XY9999",
      "SG-DEF456-AA1111",
    ]);
    expect(response.reply).toContain("SG-DEF456-AA1111");
    expect(response.reply).not.toContain("SG-OTHER1-ZZ0000");
  });

  it("handles bag summaries and checkout help grounded in policies", async () => {
    const cart = await runAssistant({
      message: "Show my bag",
      user: null,
      cart: {
        itemCount: 2,
        subtotalMinor: 159800,
        totalMinor: 188564,
        currency: "INR",
        freeShippingRemainingMinor: 0,
      },
    });
    expect(cart.intent).toBe("cart_help");
    expect(cart.reply).toContain("2 items");
    expect(cart.reply).toContain("₹1,598");
    expect(cart.actions.some((action) => action.type === "open_cart")).toBe(true);

    const checkout = await runAssistant({ message: "How do I checkout?", user: null });
    expect(checkout.intent).toBe("checkout_help");
    expect(checkout.reply).toContain("Cash on Delivery");
    expect(checkout.actions.some((action) => action.type === "open_checkout")).toBe(true);
  });

  it("uses conversation history for refinements and answers greetings", async () => {
    const refined = await runAssistant({
      message: "size L under ₹1000",
      history: [
        { role: "user", content: "Show me a T-shirt" },
        { role: "assistant", content: "Here are some options." },
      ],
      user: null,
    });
    expect(refined.intent).toBe("product_search");
    expect(refined.filters).toMatchObject({ size: "L", maxPriceMinor: 100000 });
    expect(refined.products.map((item) => item.name)).toEqual(["Gigabyte Aorus Men Tshirt"]);
    expect(refined.relaxed).toMatchObject({ size: true, budget: true });

    const greeting = await runAssistant({ message: "Hello", user: null });
    expect(greeting.intent).toBe("greeting");
    expect(greeting.suggestions.length).toBeGreaterThan(0);
  });
});

describe("optional LLM rewriting", () => {
  const llmConfig = {
    model: "test-model",
    baseUrl: "https://ai.example/v1",
    apiKey: "test-key",
  };

  it("works without any AI configuration and never calls fetch", async () => {
    const fetchImpl = vi.fn();
    const input = {
      message: "OTP request",
      intent: "product_search" as const,
      facts: "1. Man Short Sleeve Shirt — ₹799",
      draftReply: "Here is a grounded reply.",
    };
    expect(buildChatCompletionsUrl("https://api.openai.com/v1")).toBe(
      "https://api.openai.com/v1/chat/completions",
    );
    expect(buildChatCompletionsUrl("http://localhost:11434")).toBe(
      "http://localhost:11434/v1/chat/completions",
    );
    expect(validateGroundedReply("Only ₹99 today!", "Shirt costs ₹799")).toBeNull();
    expect(validateGroundedReply("Shirt costs ₹799.", "Shirt costs ₹799")).toBe(
      "Shirt costs ₹799.",
    );
    // No config -> deterministic reply and no network attempt.
    const response = await runAssistant({
      message: "Show me a shirt under ₹800",
      user: null,
      llm: { fetchImpl: fetchImpl as unknown as typeof fetch },
    });
    expect(response.aiGenerated).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(input.draftReply).toContain("grounded");
  });

  it("uses a configured LLM rewrite only for wording while products stay deterministic", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  "Best pick: Gigabyte Aorus Men Tshirt by Gigabyte at ₹7,579, rated 4.0/5 from 950 reviews, with size M in stock.",
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const response = await runAssistant({
      message: "Show me a T-shirt in size M under ₹800",
      user: null,
      llm: { config: llmConfig, fetchImpl: fetchImpl as unknown as typeof fetch },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(response.aiGenerated).toBe(true);
    expect(response.reply).toContain("Best pick");
    expect(response.products[0]!.name).toBe("Gigabyte Aorus Men Tshirt");
    expect(response.products[0]!.variant?.id).toBe("gigabyte-aorus-men-tshirt-m");
    expect(response.actions.some((action) => action.type === "add_to_cart")).toBe(true);
    expect(response.grounded).toBe(true);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://ai.example/v1/chat/completions");
    const body = JSON.parse(String(init.body)) as { model: string; messages: { content: string }[] };
    expect(body.model).toBe("test-model");
    const prompt = body.messages.map((message) => message.content).join("\n");
    expect(prompt).toContain("Gigabyte Aorus Men Tshirt");
    expect(prompt).not.toContain("customer@example.com");
  });

  it("rejects LLM output that invents prices and falls back to the deterministic reply", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Grab this shirt today for only ₹99!" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const response = await runAssistant({
      message: "Show me a T-shirt in size M under ₹800",
      user: null,
      llm: { config: llmConfig, fetchImpl: fetchImpl as unknown as typeof fetch },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(response.aiGenerated).toBe(false);
    expect(response.reply).toContain("₹7,579");
    expect(response.reply).not.toContain("₹99");
  });

  it("falls back to the deterministic reply when the LLM request fails", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("provider timeout");
    });
    const response = await runAssistant({
      message: "Show me a T-shirt in size M under ₹800",
      user: null,
      llm: { config: llmConfig, fetchImpl: fetchImpl as unknown as typeof fetch },
    });
    expect(response.aiGenerated).toBe(false);
    expect(response.reply).toContain("Gigabyte Aorus Men Tshirt");
  });

  it("never sends order history to the LLM", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "should not be used" } }] }), {
        status: 200,
      }),
    );
    const response = await runAssistant({
      message: "Where is my last order?",
      user: CUSTOMER,
      llm: { config: llmConfig, fetchImpl: fetchImpl as unknown as typeof fetch },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(response.aiGenerated).toBe(false);
    expect(response.orders[0]!.orderNumber).toBe("SG-ABC123-XY9999");
  });

  it("can rewrite a policy answer while keeping citations deterministic", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "Refunds are initiated within 1–2 business days after inspection and usually reach you in 5–7 business days.",
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const response = await runAssistant({
      message: "How long does a refund take?",
      user: null,
      llm: { config: llmConfig, fetchImpl: fetchImpl as unknown as typeof fetch },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(response.aiGenerated).toBe(true);
    expect(response.policies[0]!.slug).toBe("refund");
    expect(response.actions.some((action) => action.type === "open_policy")).toBe(true);
  });
});
