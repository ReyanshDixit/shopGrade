import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { ApiError, conflict, notFound, unprocessable } from "@/lib/errors";
import { containsSensitiveCredentials, redactCatalogPersonalData, storedDemoEta } from "./protocol";
import { createHash } from "node:crypto";
import { calculateTotals, decimalToMinor, formatMinor, FREE_SHIPPING_THRESHOLD_MINOR } from "@/lib/money";
import { hybridSearchProducts } from "@/lib/search/hybrid-search";
import {
  getProductBySlug,
  type ProductDetailDto,
} from "@/lib/services/product-service";
import {
  getOrderForUser,
  listOrdersForUser,
} from "@/lib/services/order-service";
import {
  estimateShippingForProduct,
  zoneForDestination,
  type ShippingDestination,
} from "@/lib/services/shipping-service";
import { statusLabel } from "@/lib/domain/orders";
import { enforceRateLimit } from "@/lib/rate-limit";
import { cacheAside } from "@/lib/cache";
import { resolveCategorySlugs } from "@/lib/services/search-service";
import type { SessionUser } from "@/lib/auth/types";
import type { AssistantOrder, AssistantProduct } from "@/lib/ai/types";

export const GRADE_TOOL_NAMES = [
  "search_products",
  "get_product_details",
  "place_demo_order",
  "get_order_status",
  "estimate_shipping",
  "list_user_orders",
] as const;

export type GradeToolName = (typeof GRADE_TOOL_NAMES)[number];

export interface GradeToolDefinition {
  type: "function";
  function: {
    name: GradeToolName;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** JSON-schema tool definitions passed to the local Ollama chat model. */
export const GRADE_TOOL_DEFINITIONS: GradeToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "search_products",
      description:
        "Search the full 2,000-product ShopGrade catalog with hybrid lexical + vector retrieval. Understands aisles (electronics, grocery, furniture, beauty, etc.) and fashion hierarchy such as 'fashion', 'boys clothes' and 'girls dresses'.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Natural language product query" },
          limit: { type: "integer", minimum: 1, maximum: 8, default: 4 },
          category: {
            type: "string",
            description: "Optional category slug filter (for example electronics, fashion, boys-outerwear)",
          },
          min_price: { type: "number", minimum: 0, description: "Optional minimum price in INR" },
          max_price: { type: "number", minimum: 0, description: "Optional maximum price in INR" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_product_details",
      description: "Get full details for one product by its id or slug.",
      parameters: {
        type: "object",
        properties: { product_id: { type: "string", description: "Product id (e.g. sgc1a2b3c4d5e6f) or slug" } },
        required: ["product_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "place_demo_order",
      description:
        "Place a real demo order for the signed-in shopper. No payment is taken; the order is stored with status demo_placed. Only call when the shopper explicitly asks to place a demo order.",
      parameters: {
        type: "object",
        properties: {
          product_id: { type: "string", description: "Product id or slug" },
          quantity: { type: "integer", minimum: 1, maximum: 10, default: 1 },
          address: {
            description: "Optional delivery address string or object (line1, city, state, postalCode)",
            oneOf: [{ type: "string" }, { type: "object" }],
          },
        },
        required: ["product_id", "quantity"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_order_status",
      description:
        "Get the real status, items and timeline of an order belonging to the signed-in shopper. Accepts an order id or order number.",
      parameters: {
        type: "object",
        properties: { order_id: { type: "string", description: "Order id or order number (e.g. SG-...)" } },
        required: ["order_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "estimate_shipping",
      description:
        "Calculate deterministic shipping cost and delivery ETA from the shipping rules table for a product and destination.",
      parameters: {
        type: "object",
        properties: {
          product_id: { type: "string", description: "Product id or slug" },
          destination: {
            description: "Destination string (city, state or 6-digit pincode) or structured address",
            oneOf: [{ type: "string" }, { type: "object" }],
          },
        },
        required: ["product_id", "destination"],
      },
    },
  },
];

const listUserOrdersDefinition: GradeToolDefinition = {
  type: "function",
  function: {
    name: "list_user_orders",
    description:
      "List the signed-in shopper's own recent orders (newest first). Scoped strictly to the session user; never returns another user's orders. New users get an empty list.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 20, default: 5 },
      },
    },
  },
};
GRADE_TOOL_DEFINITIONS.push(listUserOrdersDefinition);

export interface GradeToolContext {
  user: SessionUser | null;
  demoOrderKey?: string;
}

export interface GradeToolTrace {
  name: GradeToolName;
  arguments: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

export interface ProductDetailsResult {
  id: string;
  name: string;
  slug: string;
  brand: string;
  categoryPath: string;
  description: string;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  currency: string;
  images: string[];
  stock: number;
  attributes: Record<string, string>;
  variants: { id: string; size: string; sku: string; priceMinor: number; available: number }[];
}

function categoryPath(category: {
  slug: string;
  parent: { slug: string; parent: { slug: string } | null } | null;
}): string {
  return [category.parent?.parent?.slug, category.parent?.slug, category.slug]
    .filter(Boolean)
    .join("/");
}

export async function getProductDetailsTool(productId: string): Promise<ProductDetailsResult> {
  const identifier = productId.trim();
  const product = await db().product.findFirst({
    where: {
      status: "ACTIVE",
      OR: [{ id: identifier }, { slug: identifier.toLowerCase() }],
    },
    include: {
      category: { include: { parent: { include: { parent: true } } } },
      images: { orderBy: { position: "asc" } },
      variants: { where: { isActive: true }, orderBy: { price: "asc" } },
    },
  });
  if (!product) throw notFound("Product not found");
  const variants = product.variants.map((variant) => ({
    id: variant.id,
    size: variant.name,
    sku: variant.sku,
    priceMinor: decimalToMinor(variant.price),
    available: Math.max(0, variant.stock - variant.reserved),
  }));
  const priceMinor = decimalToMinor(product.basePrice);
  const specs =
    product.specs && typeof product.specs === "object" && !Array.isArray(product.specs)
      ? Object.fromEntries(
          Object.entries(product.specs as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
        )
      : {};
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    brand: product.brand,
    categoryPath: categoryPath(product.category),
    description: product.description,
    priceMinor,
    compareAtPriceMinor: variants
      .map((variant) => product.variants.find((row) => row.id === variant.id)?.compareAtPrice)
      .map((value) => (value ? decimalToMinor(value) : null))
      .find((value): value is number => value !== null && value > priceMinor) ?? null,
    currency: product.currency,
    images: product.images.map((image) => image.url),
    stock: variants.reduce((sum, variant) => sum + variant.available, 0),
    attributes: { ...specs, Category: specs.Category ?? product.category.name, CategoryPath: categoryPath(product.category) },
    variants,
  };
}

export function detailToAssistantProduct(
  detail: ProductDetailDto,
  reason?: string,
): AssistantProduct {
  const inStock = detail.variants.filter((variant) => variant.inStock);
  const chosen = inStock[0] ?? detail.variants[0] ?? null;
  return {
    id: detail.id,
    name: detail.name,
    slug: detail.slug,
    brand: detail.brand,
    categoryName: detail.category.name,
    categorySlug: detail.category.slug,
    priceMinor: detail.priceMinor,
    compareAtPriceMinor: detail.compareAtPriceMinor,
    currency: detail.currency,
    rating: detail.rating,
    reviewCount: detail.reviewCount,
    image: detail.image,
    imageAlt: detail.imageAlt,
    catalogSource: detail.catalogSource,
    purchasable: detail.purchasable,
    inStock: detail.inStock,
    available: detail.totalAvailable,
    variant: chosen
      ? {
          id: chosen.id,
          name: chosen.name,
          sku: chosen.sku,
          attributes: chosen.attributes,
          priceMinor: chosen.priceMinor,
          compareAtPriceMinor: chosen.compareAtPriceMinor,
          available: chosen.available,
          inStock: chosen.inStock,
        }
      : null,
    availableSizes: detail.variants.map((variant) => variant.name),
    reasons: reason ? [reason] : [],
    href: `/products/${detail.slug}`,
  };
}

function asDestination(value: unknown): string | ShippingDestination {
  if (typeof value === "string" && value.trim()) return value.trim().slice(0, 200);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    return {
      city: typeof record.city === "string" ? record.city.slice(0, 100) : undefined,
      state: typeof record.state === "string" ? record.state.slice(0, 100) : undefined,
      postalCode:
        typeof record.postalCode === "string"
          ? record.postalCode.slice(0, 12)
          : typeof record.pincode === "string"
            ? record.pincode.slice(0, 12)
            : undefined,
    };
  }
  return "India";
}

function shippingAddressFor(
  address: unknown,
  user: SessionUser,
  fallback: { city: string; state: string; postalCode: string },
): Record<string, string> {
  if (typeof address === "string" && address.trim()) {
    return {
      fullName: user.name,
      phone: "Not provided",
      line1: address.trim().slice(0, 200),
      city: fallback.city,
      state: fallback.state,
      postalCode: fallback.postalCode,
      country: "IN",
    };
  }
  if (address && typeof address === "object" && !Array.isArray(address)) {
    const record = address as Record<string, unknown>;
    const text = (key: string, fallbackValue = "") =>
      typeof record[key] === "string" && record[key] ? String(record[key]).slice(0, 200) : fallbackValue;
    return {
      fullName: text("fullName", user.name),
      phone: text("phone", "Not provided"),
      line1: text("line1", "Demo delivery address"),
      line2: text("line2"),
      city: text("city", fallback.city),
      state: text("state", fallback.state),
      postalCode: text("postalCode", fallback.postalCode),
      country: text("country", "IN"),
    };
  }
  return {
    fullName: user.name,
    phone: "Not provided",
    line1: "Demo delivery address",
    city: fallback.city,
    state: fallback.state,
    postalCode: fallback.postalCode,
    country: "IN",
  };
}

export interface PlaceDemoOrderResult {
  orderId: string;
  orderNumber: string;
  status: "demo_placed";
  statusLabel: string;
  productId: string;
  productName: string;
  productSlug: string;
  variantName: string;
  quantity: number;
  unitPriceMinor: number;
  subtotalMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  shippingZone: string;
  minDays: number;
  maxDays: number;
  etaFrom: string;
  etaTo: string;
  shippingAddress: Record<string, string>;
  placedAt: string;
}

/**
 * Places a real demo order: locks and decrements stock, writes an Order row
 * with status DEMO_PLACED plus an OrderItem and an OrderEvent, inside one
 * database transaction. No payment is collected and no fake order is seeded.
 */
export async function placeDemoOrderTool(input: {
  productId: string;
  quantity: number;
  address?: unknown;
  user: SessionUser;
  requestKey: string;
}): Promise<PlaceDemoOrderResult> {
  if (getEnv().PAYMENTS_DEMO_MODE === false) throw conflict("Demo ordering is disabled");
  if (!/^[0-9a-f]{64}$/.test(input.requestKey)) throw unprocessable("Invalid demo request key");
  const quantity = input.quantity;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw unprocessable("Quantity must be between 1 and 10");
  }
  const identifier = input.productId.trim();
  const product = await db().product.findFirst({
    where: { status: "ACTIVE", catalogSource: "DEMO", OR: [{ id: identifier }, { slug: identifier.toLowerCase() }] },
    include: {
      variants: { where: { isActive: true }, orderBy: { price: "asc" } },
    },
  });
  if (!product || product.status !== "ACTIVE" || product.catalogSource !== "DEMO") throw notFound("Demo product not found");
  const variant =
    product.variants.find((row) => row.stock - row.reserved >= quantity) ??
    product.variants.find((row) => row.stock - row.reserved > 0);
  if (!variant) throw conflict("This product is out of stock");
  const available = variant.stock - variant.reserved;
  if (available < quantity) throw conflict(`Only ${available} unit(s) available`);

  const defaultAddress = await db().address.findFirst({
    where: { userId: input.user.id },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  const fallback = {
    city: defaultAddress?.city ?? "Bengaluru",
    state: defaultAddress?.state ?? "Karnataka",
    postalCode: defaultAddress?.postalCode ?? "560001",
  };
  const shippingAddress = shippingAddressFor(input.address, input.user, fallback);
  const destination = input.address
    ? asDestination(input.address)
    : defaultAddress
      ? { city: defaultAddress.city, state: defaultAddress.state, postalCode: defaultAddress.postalCode }
      : "560001";
  const estimate = await estimateShippingForProduct({
    productId: product.id,
    quantity,
    destination,
  });
  const unitPriceMinor = decimalToMinor(variant.price);
  const { subtotalMinor, shippingMinor, taxMinor, totalMinor } = calculateTotals([{ unitPriceMinor, quantity }]);
  const { minorToDecimal } = await import("@/lib/services/order-service");
  const key = createHash("sha256").update(JSON.stringify([input.requestKey, product.id, quantity, shippingAddress.postalCode])).digest("hex");
  const orderNumber = `SG-${key.slice(0, 16).toUpperCase()}-${key.slice(16, 32).toUpperCase()}`;
  if (await db().order.findFirst({ where: { orderNumber, userId: input.user.id }, select: { id: true } })) {
    throw conflict("This exact demo order was already submitted. Check your orders before creating another.");
  }

  const order = await db().$transaction(async (tx) => {
    const eligible = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Product"
      WHERE "id" = ${product.id} AND "status" = 'ACTIVE' AND "catalogSource" = 'DEMO'
      FOR UPDATE
    `;
    if (eligible.length !== 1) throw conflict("Demo product is no longer eligible");
    const locked = await tx.$queryRaw<{ id: string; stock: number }[]>`
      UPDATE "ProductVariant"
      SET "stock" = "stock" - ${quantity}
      WHERE "id" = ${variant.id} AND "productId" = ${product.id} AND "isActive" = TRUE
        AND "stock" - "reserved" >= ${quantity}
      RETURNING "id", "stock"
    `;
    if (locked.length !== 1) throw conflict("Not enough stock available for this product");
    const created = await tx.order.create({
      data: {
        orderNumber,
        userId: input.user.id,
        status: "DEMO_PLACED",
        currency: product.currency,
        subtotal: minorToDecimal(subtotalMinor),
        discountTotal: minorToDecimal(0),
        shippingTotal: minorToDecimal(shippingMinor),
        taxTotal: minorToDecimal(taxMinor),
        grandTotal: minorToDecimal(totalMinor),
        shippingAddress: shippingAddress as Prisma.InputJsonValue,
        email: input.user.email,
        notes: `Demo order placed by Grade. No payment collected. ETA ${estimate.etaFrom} to ${estimate.etaTo}.`,
      },
      select: { id: true, orderNumber: true, createdAt: true },
    });
    await tx.orderItem.create({
      data: {
        orderId: created.id,
        productId: product.id,
        variantId: variant.id,
        name: product.name,
        sku: variant.sku,
        variantName: variant.name,
        unitPrice: minorToDecimal(unitPriceMinor),
        quantity,
        total: minorToDecimal(subtotalMinor),
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: created.id,
        type: "demo.order_placed",
        message: `Demo order placed by Grade; simulated delivery estimate ${estimate.etaFrom} to ${estimate.etaTo} (${estimate.zoneName})`,
        metadata: {
          zone: estimate.zone,
          minDays: estimate.minDays,
          maxDays: estimate.maxDays,
          etaFrom: estimate.etaFrom,
          etaTo: estimate.etaTo,
          quantity,
          shippingMinor,
        },
      },
    });
    return created;
  });

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: "demo_placed",
    statusLabel: statusLabel("DEMO_PLACED"),
    productId: product.id,
    productName: product.name,
    productSlug: product.slug,
    variantName: variant.name,
    quantity,
    unitPriceMinor,
    subtotalMinor,
    shippingMinor,
    taxMinor,
    totalMinor,
    currency: product.currency,
    shippingZone: estimate.zone,
    minDays: estimate.minDays,
    maxDays: estimate.maxDays,
    etaFrom: estimate.etaFrom,
    etaTo: estimate.etaTo,
    shippingAddress,
    placedAt: order.createdAt.toISOString(),
  };
}

export interface OrderStatusResult {
  id: string;
  orderNumber: string;
  status: string;
  statusLabel: string;
  paymentStatus: string | null;
  demoEta?: { from: string; to: string } | null;
  totalMinor: number;
  currency: string;
  createdAt: string;
  itemCount: number;
  items: { name: string; variantName: string; quantity: number; totalMinor: number }[];
  events: { type: string; message: string; createdAt: string }[];
}

export async function getOrderStatusTool(input: {
  orderId: string;
  user: SessionUser;
}): Promise<OrderStatusResult> {
  const identifier = input.orderId.trim();
  const order = await db().order.findFirst({
    where: {
      userId: input.user.id,
      OR: [{ id: identifier }, { orderNumber: identifier.toUpperCase() }],
    },
    include: {
      items: true,
      events: { orderBy: { createdAt: "asc" } },
      payments: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!order) throw notFound("Order not found for this account");
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status.toLowerCase(),
    statusLabel: statusLabel(order.status),
    paymentStatus: order.payments[0]?.provider === "demo" ? "SIMULATED" : order.payments[0]?.status ?? null,
    demoEta: order.status === "DEMO_PLACED" ? storedDemoEta(order.events) : null,
    totalMinor: decimalToMinor(order.grandTotal),
    currency: order.currency,
    createdAt: order.createdAt.toISOString(),
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    items: order.items.map((item) => ({
      name: item.name,
      variantName: item.variantName,
      quantity: item.quantity,
      totalMinor: decimalToMinor(item.total),
    })),
    events: order.events.map((event) => ({
      type: event.type,
      message: event.message,
      createdAt: event.createdAt.toISOString(),
    })),
  };
}

export interface UserOrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  statusLabel: string;
  totalMinor: number;
  currency: string;
  createdAt: string;
  itemCount: number;
  items: { name: string; variantName: string; quantity: number; totalMinor: number }[];
}

export interface ListUserOrdersResult {
  userId: string;
  orders: UserOrderSummary[];
}

/** Orders for exactly this user id (from the session), newest first. */
export async function listUserOrdersTool(input: {
  user: SessionUser;
  limit?: number;
}): Promise<ListUserOrdersResult> {
  const limit = Math.max(1, Math.min(20, Math.floor(input.limit ?? 5)));
  const orders = await listOrdersForUser(input.user.id, limit);
  return {
    userId: input.user.id,
    orders: orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status.toLowerCase(),
      statusLabel: statusLabel(order.status),
      totalMinor: order.totalMinor,
      currency: order.currency,
      createdAt: order.createdAt,
      itemCount: order.itemCount,
      items: order.items.map((item) => ({
        name: item.name,
        variantName: item.variantName,
        quantity: item.quantity,
        totalMinor: item.totalMinor,
      })),
    })),
  };
}

export async function estimateShippingTool(input: {
  productId: string;
  destination: unknown;
}) {
  const estimate = await estimateShippingForProduct({
    productId: input.productId,
    quantity: 1,
    destination: asDestination(input.destination),
  });
  const totals = calculateTotals([{ unitPriceMinor: estimate.unitPriceMinor, quantity: estimate.quantity }]);
  return {
    ...estimate,
    shippingMinor: totals.shippingMinor,
    taxMinor: totals.taxMinor,
    totalMinor: totals.totalMinor,
    freeShipping: totals.shippingMinor === 0,
    freeShippingThresholdMinor: FREE_SHIPPING_THRESHOLD_MINOR,
  };
}

export function orderStatusToAssistantOrder(result: OrderStatusResult | {
  id: string;
  orderNumber: string;
  status: string;
  statusLabel: string;
  paymentStatus: string | null;
  totalMinor: number;
  currency: string;
  createdAt: string;
  items: { name: string; variantName: string; quantity: number; totalMinor: number }[];
}): AssistantOrder {
  return {
    id: result.id,
    orderNumber: result.orderNumber,
    status: result.status.toUpperCase(),
    statusLabel: result.statusLabel,
    paymentStatus: result.paymentStatus,
    paymentStatusCode: result.paymentStatus,
    totalMinor: result.totalMinor,
    currency: result.currency,
    createdAt: result.createdAt,
    itemCount: result.items.reduce((sum, item) => sum + item.quantity, 0),
    items: result.items,
    href: "/account/orders",
  };
}

export function orderRecordToAssistantOrder(order: Awaited<ReturnType<typeof getOrderForUser>>): AssistantOrder {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    statusLabel: statusLabel(order.status),
    paymentStatus: null,
    paymentStatusCode: null,
    totalMinor: order.totalMinor,
    currency: order.currency,
    createdAt: order.createdAt,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    items: order.items.map((item) => ({
      name: item.name,
      variantName: item.variantName,
      quantity: item.quantity,
      totalMinor: item.totalMinor,
    })),
    href: "/account/orders",
  };
}

const searchArgsSchema = z.object({
  query: z.string().trim().min(1).max(300),
  limit: z.coerce.number().int().min(1).max(8).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  min_price: z.coerce.number().min(0).max(10_000_000).optional(),
  max_price: z.coerce.number().min(0).max(10_000_000).optional(),
}).strict();
const productArgsSchema = z.object({ product_id: z.string().trim().min(1).max(160) }).strict();
const placeOrderArgsSchema = z.object({
  product_id: z.string().trim().min(1).max(160),
  quantity: z.coerce.number().int().min(1).max(10).default(1),
  address: z.union([z.string().trim().min(1).max(200), z.object({ postalCode: z.string().regex(/^\d{6}$/) }).strict()]).optional(),
}).strict();
const orderStatusArgsSchema = z.object({ order_id: z.string().trim().min(1).max(120) }).strict();
const listOrdersArgsSchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).optional(),
}).strict();
const shippingArgsSchema = z.object({
  product_id: z.string().trim().min(1).max(160),
  destination: z.union([z.string().trim().min(1).max(200), z.object({ city: z.string().max(100).optional(), state: z.string().max(100).optional(), postalCode: z.string().max(12).optional(), pincode: z.string().max(12).optional() }).strict()]),
}).strict();

export interface ToolExecutionResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

/** Central tool dispatcher used by both the LLM tool loop and deterministic fallback. */
export async function executeGradeTool(
  name: GradeToolName,
  rawArgs: Record<string, unknown>,
  context: GradeToolContext,
): Promise<ToolExecutionResult> {
  try {
    switch (name) {
      case "search_products": {
        const args = searchArgsSchema.parse(rawArgs);
        if (containsSensitiveCredentials(args.query)) return { ok: false, error: "Do not include credentials in a catalog search" };
        const query = redactCatalogPersonalData(args.query);
        if (!query) return { ok: false, error: "Describe the product you want to find" };
        const limit = args.limit ?? 4;
        const minPriceMinor = args.min_price !== undefined ? Math.round(args.min_price * 100) : undefined;
        const maxPriceMinor = args.max_price !== undefined ? Math.round(args.max_price * 100) : undefined;
        // Search is public catalog retrieval, so a short Redis cache-aside layer
        // is safe. The `search:` prefix is purged by every catalog/product write.
        const cacheKey = `search:grade:v2:${createHash("sha256").update(JSON.stringify({
          q: query.toLowerCase(),
          limit,
          category: args.category?.trim().toLowerCase() ?? null,
          minPriceMinor: minPriceMinor ?? null,
          maxPriceMinor: maxPriceMinor ?? null,
        })).digest("hex")}`;
        const data = await cacheAside(cacheKey, 60, async () => {
          const categorySlugs = args.category
            ? await resolveCategorySlugs(args.category.toLowerCase())
            : undefined;
          if (categorySlugs && categorySlugs.length === 0) {
            return {
              categoryPath: args.category ?? null,
              embeddingUsed: false,
              backend: "lexical" as const,
              products: [],
            };
          }
          const result = await hybridSearchProducts({
            query,
            limit,
            inStockOnly: false,
            categorySlugs,
            minPriceMinor,
            maxPriceMinor,
          });
          const details = await Promise.all(
            result.hits.slice(0, limit).map(async (hit) => {
              const detail = await getProductBySlug(hit.product.slug);
              if (!detail) return null;
              const reason =
                hit.vectorScore > 0
                  ? "Semantic catalog match"
                  : result.intent.categoryPath
                    ? `Matches ${result.intent.categoryPath.replace(/\//g, " > ")}`
                    : "Catalog match";
              return {
                ...detailToAssistantProduct(detail, reason),
                score: Math.round(hit.score * 1000) / 1000,
                textScore: Math.round(hit.textScore * 1000) / 1000,
                vectorScore: Math.round(hit.vectorScore * 1000) / 1000,
              };
            }),
          );
          return {
            categoryPath: result.intent.categoryPath,
            embeddingUsed: result.embeddingUsed,
            backend: result.backend,
            products: details.filter((item): item is NonNullable<typeof item> => Boolean(item)),
          };
        });
        return { ok: true, data: { ...data, query } };
      }
      case "get_product_details": {
        const args = productArgsSchema.parse(rawArgs);
        return { ok: true, data: await getProductDetailsTool(args.product_id) };
      }
      case "place_demo_order": {
        if (!context.user) return { ok: false, error: "Sign in to place a demo order" };
        if (!context.demoOrderKey) return { ok: false, error: "Start a shopping conversation, then confirm the demo order on the next turn. No order was created." };
        const args = placeOrderArgsSchema.parse(rawArgs);
        // Independent of how the request was phrased or routed, a single
        // account may place at most 5 demo orders per 5 minutes.
        await enforceRateLimit({
          key: `agent:place-order:${context.user.id}`,
          limit: 5,
          windowMs: 5 * 60_000,
        });
        return {
          ok: true,
          data: await placeDemoOrderTool({
            productId: args.product_id,
            quantity: args.quantity,
            address: args.address,
            user: context.user,
            requestKey: context.demoOrderKey,
          }),
        };
      }
      case "get_order_status": {
        if (!context.user) return { ok: false, error: "Sign in to check your order status" };
        const args = orderStatusArgsSchema.parse(rawArgs);
        return { ok: true, data: await getOrderStatusTool({ orderId: args.order_id, user: context.user }) };
      }
      case "list_user_orders": {
        if (!context.user) return { ok: false, error: "Sign in to view your orders" };
        const args = listOrdersArgsSchema.parse(rawArgs);
        return { ok: true, data: await listUserOrdersTool({ user: context.user, limit: args.limit }) };
      }
      case "estimate_shipping": {
        const args = shippingArgsSchema.parse(rawArgs);
        return { ok: true, data: await estimateShippingTool({ productId: args.product_id, destination: args.destination }) };
      }
      default:
        return { ok: false, error: `Unknown tool: ${String(name)}` };
    }
  } catch (error) {
    return { ok: false, error: error instanceof ApiError ? error.message : error instanceof z.ZodError ? "Invalid tool arguments" : "Tool execution failed; please try again" };
  }
}

export function summarizeToolResult(name: GradeToolName, result: ToolExecutionResult): string {
  if (!result.ok) return `failed: ${result.error ?? "unknown error"}`;
  switch (name) {
    case "search_products": {
      const data = result.data as { products?: unknown[]; backend?: string };
      return `${data.products?.length ?? 0} product(s), ${data.backend ?? "lexical"} retrieval`;
    }
    case "place_demo_order": {
      const data = result.data as PlaceDemoOrderResult;
      return `order ${data.orderNumber} placed (${data.status})`;
    }
    case "get_order_status": {
      const data = result.data as OrderStatusResult;
      return `order ${data.orderNumber}: ${data.statusLabel}`;
    }
    case "estimate_shipping": {
      const data = result.data as Awaited<ReturnType<typeof estimateShippingTool>>;
      return `${formatMinor(data.shippingMinor, data.currency)} shipping, ETA ${data.etaFrom} to ${data.etaTo}`;
    }
    case "list_user_orders": {
      const data = result.data as ListUserOrdersResult;
      return `${data.orders.length} order(s) for signed-in user`;
    }
    case "get_product_details": {
      const data = result.data as ProductDetailsResult;
      return `${data.name} (${data.categoryPath})`;
    }
  }
}

export { zoneForDestination };
