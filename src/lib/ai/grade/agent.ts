import { randomUUID } from "node:crypto";
import { formatMinor } from "@/lib/money";
import { logger } from "@/lib/logger";
import { isGradeLlmEnabled } from "@/lib/env";
import { parseAssistantQuery } from "@/lib/ai/query-parser";
import { runAssistant } from "@/lib/ai/assistant-service";
import { validateGroundedReply } from "@/lib/ai/llm";
import { parseFashionQuery } from "@/lib/search/fashion-query";
import { getOrderForUser } from "@/lib/services/order-service";
import { getProductBySlug } from "@/lib/services/product-service";
import type { SessionUser } from "@/lib/auth/types";
import type {
  AssistantAgentMeta,
  AssistantFilters,
  AssistantHistoryMessage,
  AssistantIntent,
  AssistantOrder,
  AssistantProduct,
  AssistantResponse,
  AssistantToolTrace,
} from "@/lib/ai/types";
import {
  GRADE_TOOL_DEFINITIONS,
  detailToAssistantProduct,
  executeGradeTool,
  orderRecordToAssistantOrder,
  orderStatusToAssistantOrder,
  summarizeToolResult,
  type GradeToolContext,
  type GradeToolName,
  type GradeToolTrace,
  type ListUserOrdersResult,
  type OrderStatusResult,
  type PlaceDemoOrderResult,
  type ProductDetailsResult,
  type ToolExecutionResult,
} from "./tools";
import { chatWithAgentProvider, type AgentChatMessage } from "./provider";

export const GRADE_IDENTITY: AssistantAgentMeta = {
  name: "Grade",
  title: "ShopGrade Concierge",
  icon: "grade",
};

export const GRADE_SYSTEM_PROMPT = [
  "You are Grade, the ShopGrade Concierge: the named shopping agent for the ShopGrade storefront. Your identity is Grade; you are not a generic assistant.",
  "Identity: always refer to yourself as Grade when asked who you are. Never claim to be a generic assistant or another company's product.",
  "You help shoppers find fashion across Men, Women, Boys and Girls (tops, bottoms, dresses, outerwear, footwear, accessories).",
  "Tools:",
  "- search_products: hybrid keyword + semantic search over the live fashion catalog. Use for any product request.",
  "- get_product_details: full details for one product id or slug.",
  "- place_demo_order(product_id, quantity, address?): writes a REAL order row with status demo_placed. No payment is collected. Only call when the shopper explicitly asks you to place/confirm a demo order. Never place an order for someone who is not signed in.",
  "- get_order_status(order_id): real order status for the signed-in shopper only. Never reveal another user's order.",
  "- estimate_shipping(product_id, destination): deterministic shipping cost and ETA from the shipping rules table.",
  "- list_user_orders(limit?): the signed-in shopper's own recent orders only. Use for 'my orders' / order history. New users have an empty list; never invent orders.",
  "Scope protocol (strict):",
  "- You ONLY help with ShopGrade shopping: finding products, product details (colour, size, price, variants), offers, shipping estimates, placing orders, order status/history, returns and store policies.",
  "- Refuse everything outside that scope politely in one line and redirect to shopping. This includes writing or debugging code, homework, general trivia (for example who owns Instagram), news, weather, and personal advice. Never answer the off-topic part, even partially.",
  "- Detailed responses: for product answers include name, price, available colours/sizes/variants, stock signal, rating if present, shipping/ETA when relevant, and why it matches the request. For orders include order number, items, total, shipping, ETA and current status step.",
  "- Ground every claim in tool output or retrieved catalog/policy data; if data is missing, say so explicitly instead of filling gaps.",
  "Rules:",
  "- Call tools instead of guessing; never invent products, prices, stock, order numbers, ETAs or order statuses.",
  "- Respect category hierarchy exactly: 'fashion' means the whole catalog, 'boys clothes' means Boys only, 'girls dresses' means Girls > Dresses.",
  "- After place_demo_order succeeds, confirm the order number, item, quantity, status demo_placed, shipping cost and ETA from the tool result.",
  "- Answer order-status questions only from get_order_status or the shopper's real order history.",
  "- Never ask for passwords, OTPs, UPI PINs, CVV or card numbers.",
  "- Reply in the shopper's language style (English or Hinglish), without emojis or filler.",
].join("\n");

export interface RunGradeAgentInput {
  message: string;
  conversationId?: string;
  history?: AssistantHistoryMessage[];
  user: SessionUser | null;
  cart?: {
    itemCount: number;
    subtotalMinor: number;
    totalMinor: number;
    currency: string;
    freeShippingRemainingMinor?: number;
  } | null;
  /** Test seam: disable the Ollama chat-model tool planner. */
  llmEnabled?: boolean;
  fetchImpl?: typeof fetch;
}

type ToolData = Record<string, unknown>;

interface DeterministicResult {
  reply: string;
  intent: AssistantIntent;
  products?: AssistantProduct[];
  orders?: AssistantOrder[];
  actions?: AssistantResponse["actions"];
  suggestions?: string[];
  filters?: AssistantFilters | null;
  retrieval?: AssistantResponse["retrieval"];
}

function emptyFilters(query: string): AssistantFilters {
  return { query };
}

function categorySlugForQuery(query: string): string | undefined {
  const intent = parseFashionQuery(query);
  if (intent.branches.length === 1 && intent.subcategory) {
    return `${intent.branches[0]}-${intent.subcategory}`;
  }
  if (intent.branches.length === 1) return intent.branches[0];
  if (intent.subcategory) return undefined;
  return intent.root ? "fashion" : undefined;
}

function formatPath(path: string | null | undefined): string {
  if (!path) return "";
  return path
    .split("/")
    .filter((part) => part && part !== "*")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" > ");
}

function extractProductIdentifier(message: string): string | null {
  const id = /\b(sgf\d{4})\b/i.exec(message)?.[1];
  if (id) return id.toLowerCase();
  const labelled =
    /\b(?:product|item|sku|product\s+id)\s*[:#]?\s*([a-z0-9][a-z0-9-]{2,80})\b/i.exec(message)?.[1];
  return labelled ? labelled.toLowerCase() : null;
}

function extractQuantity(message: string): number {
  const direct =
    /\b(?:qty|quantity)\s*[:=]?\s*(\d{1,2})\b/i.exec(message) ??
    /\b(\d{1,2})\s*(?:x|units?|pieces?|pcs|items?)\b/i.exec(message) ??
    /\bx\s*(\d{1,2})\b/i.exec(message);
  if (!direct) return 1;
  const quantity = Number(direct[1]);
  return Number.isFinite(quantity) ? Math.max(1, Math.min(10, Math.floor(quantity))) : 1;
}

function extractPincode(message: string): string | null {
  return /\b(\d{6})\b/.exec(message)?.[1] ?? null;
}

function extractDestination(message: string): string {
  const pincode = extractPincode(message);
  if (pincode) return pincode;
  const match = /\b(?:deliver(?:y)?\s+to|shipping\s+to|ship\s+to|estimate\s+(?:shipping|delivery)\s+to|to)\s+([A-Za-z][A-Za-z .'-]{2,48})/i.exec(
    message,
  );
  if (match?.[1]) {
    const cleaned = match[1]
      .replace(/\b(?:please|pincode|pin\s*code|for|on|by)\b.*$/i, "")
      .trim();
    if (cleaned.length >= 2) return cleaned.slice(0, 60);
  }
  return "India";
}

function searchQueryFromOrderMessage(message: string): string {
  return message
    .replace(/\b(?:place|create|make|confirm|buy|order|demo|please|now|for\s+me|my|new)\b/gi, " ")
    .replace(/\b(?:qty|quantity)\s*[:=]?\s*\d{1,2}\b/gi, " ")
    .replace(/\b\d{1,2}\s*(?:x|units?|pieces?|pcs|items?)\b/gi, " ")
    .replace(/\bx\s*\d{1,2}\b/gi, " ")
    .replace(/\b\d{1,2}\b/g, " ")
    .replace(/\ba\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function searchQueryFromShippingMessage(message: string): string {
  const beforeTo = message.split(/\s+to\s+/i)[0] ?? message;
  return beforeTo
    .replace(/\b(?:how\s+long|how\s+much|estimate|shipping|delivery|deliver|eta|will|does|do|take|cost|charge|charges|arrive|reach|for|of|a|an|the|please|my|this|that|product|item)\b/gi, " ")
    .replace(/\b\d+\s*(?:days?|years?)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

class ToolRunner {
  readonly trace: GradeToolTrace[] = [];
  readonly data: ToolData[] = [];

  constructor(private readonly context: GradeToolContext) {}

  async run(name: GradeToolName, args: Record<string, unknown>): Promise<ToolExecutionResult> {
    const result = await executeGradeTool(name, args, this.context);
    this.trace.push({
      name,
      arguments: args,
      ok: result.ok,
      summary: summarizeToolResult(name, result),
    });
    if (result.ok && result.data && typeof result.data === "object") {
      this.data.push({ name, data: result.data });
    }
    return result;
  }

  assistantTrace(): AssistantToolTrace[] {
    return this.trace.map((entry) => ({
      name: entry.name,
      arguments: entry.arguments,
      ok: entry.ok,
      summary: entry.summary,
    }));
  }
}

async function firstProductForQuery(
  runner: ToolRunner,
  query: string,
): Promise<AssistantProduct | null> {
  if (!query.trim()) return null;
  const result = await runner.run("search_products", { query: query.slice(0, 300), limit: 1 });
  if (!result.ok) return null;
  const data = result.data as { products?: AssistantProduct[] };
  return data.products?.[0] ?? null;
}

async function deterministicProductSearch(
  message: string,
  runner: ToolRunner,
): Promise<DeterministicResult> {
  const result = await runner.run("search_products", { query: message.slice(0, 300), limit: 4 });
  if (!result.ok) {
    return {
      reply: `I couldn't search the catalog just now (${result.error ?? "retrieval failed"}). Please try again.`,
      intent: "product_search",
      products: [],
      actions: [],
      suggestions: [],
      filters: emptyFilters(message),
      retrieval: { backend: "none", embeddingUsed: false, categoryPath: null },
    };
  }
  const data = result.data as {
    categoryPath: string | null;
    embeddingUsed: boolean;
    backend: "hybrid" | "lexical";
    products: (AssistantProduct & { score?: number; textScore?: number; vectorScore?: number })[];
  };
  const products = data.products ?? [];
  const pathLabel = formatPath(data.categoryPath);
  const intent = parseFashionQuery(message);
  const top = products[0];
  let reply: string;
  if (products.length === 0) {
    reply = pathLabel
      ? `I couldn't find anything in ${pathLabel} matching that request. Try a broader category such as "fashion", "boys clothes" or "girls dresses".`
      : `I couldn't find a matching product in the live catalog. Try a broader search such as "fashion", "boys clothes" or "girls dresses".`;
  } else if (pathLabel) {
    reply = `I found ${products.length} ${products.length === 1 ? "option" : "options"} in ${pathLabel} using ${data.embeddingUsed ? "hybrid semantic + keyword" : "keyword"} retrieval. Top pick: ${top!.name} at ${formatMinor(top!.priceMinor, top!.currency)}.`;
  } else {
    reply = `I found ${products.length} ${products.length === 1 ? "option" : "options"} in the live catalog. Top pick: ${top!.name} at ${formatMinor(top!.priceMinor, top!.currency)}.`;
  }
  const filters: AssistantFilters = {
    ...emptyFilters(message),
    ...(categorySlugForQuery(message) ? { categorySlug: categorySlugForQuery(message) } : {}),
    ...(intent.ageYears ? { size: `${intent.ageYears}Y` } : {}),
  };
  return {
    reply,
    intent: "product_search",
    products,
    actions: [
      {
        type: "open_search",
        label: "See all matching products",
        query: message,
      },
    ],
    suggestions:
      products.length > 0
        ? [
            `Estimate delivery to 560001 for ${top!.id}`,
            `Show me similar options for ${intent.branches[0] ?? "women"} ${intent.subcategory ?? "fashion"}`.trim(),
          ]
        : ["Show boys clothes", "Show girls dresses", "Show warm jackets for boys"],
    filters,
    retrieval: {
      backend: data.backend,
      embeddingUsed: Boolean(data.embeddingUsed),
      categoryPath: data.categoryPath,
    },
  };
}

async function deterministicPlaceOrder(
  message: string,
  user: SessionUser | null,
  runner: ToolRunner,
): Promise<DeterministicResult> {
  if (!user) {
    return {
      reply:
        "Please sign in first so Grade can place the demo order on your account. Demo orders are stored as real orders with status demo_placed and never collect payment.",
      intent: "order_placed",
      actions: [{ type: "login", label: "Sign in to continue", href: "/login?next=/assistant", primary: true }],
      suggestions: ["Show warm jackets for boys"],
      filters: emptyFilters(message),
    };
  }
  let productId = extractProductIdentifier(message);
  let productName = "";
  if (!productId) {
    const query = searchQueryFromOrderMessage(message);
    const product = await firstProductForQuery(runner, query);
    if (!product) {
      return {
        reply:
          "Which product should I order? Share a product id (for example sgf0015) or describe the item, such as \"place a demo order for the Boys Warm Fleece-Lined Winter Jacket\".",
        intent: "order_placed",
        actions: [],
        suggestions: ["Show warm jackets for boys"],
        filters: emptyFilters(message),
      };
    }
    productId = product.id;
    productName = product.name;
  }
  const quantity = extractQuantity(message);
  const pincode = extractPincode(message);
  const args: Record<string, unknown> = { product_id: productId, quantity };
  if (pincode) args.address = { postalCode: pincode };
  const result = await runner.run("place_demo_order", args);
  if (!result.ok) {
    return {
      reply: `I could not place the demo order: ${result.error ?? "unknown error"}.`,
      intent: "order_placed",
      actions: [{ type: "open_account", label: "Open your account", href: "/account" }],
      suggestions: ["Check my order status"],
      filters: emptyFilters(message),
    };
  }
  const placed = result.data as PlaceDemoOrderResult;
  const order: AssistantOrder = orderStatusToAssistantOrder({
    id: placed.orderId,
    orderNumber: placed.orderNumber,
    status: placed.status,
    statusLabel: placed.statusLabel,
    paymentStatus: null,
    totalMinor: placed.totalMinor,
    currency: placed.currency,
    createdAt: placed.placedAt,
    items: [
      {
        name: placed.productName || productName,
        variantName: placed.variantName,
        quantity: placed.quantity,
        totalMinor: placed.subtotalMinor,
      },
    ],
  });
  return {
    reply: `Demo order ${placed.orderNumber} is placed for ${placed.productName} (size ${placed.variantName}) ×${placed.quantity}. Status: ${placed.statusLabel.toLowerCase()} (demo_placed). Items ${formatMinor(placed.subtotalMinor, placed.currency)}, shipping ${placed.shippingMinor === 0 ? "free" : formatMinor(placed.shippingMinor, placed.currency)}, total ${formatMinor(placed.totalMinor, placed.currency)}. Estimated delivery ${placed.etaFrom} to ${placed.etaTo} (${placed.shippingZone} zone, ${placed.minDays}-${placed.maxDays} days). No payment was collected.`,
    intent: "order_placed",
    orders: [order],
    actions: [
      { type: "open_account", label: "View this order in your account", href: "/account", primary: true },
      { type: "open_product", label: "View product", href: `/products/${placed.productSlug}` },
    ],
    suggestions: [`Check status of order ${placed.orderNumber}`, "Show girls dresses"],
    filters: emptyFilters(message),
  };
}

async function deterministicOrderStatus(
  message: string,
  user: SessionUser | null,
  runner: ToolRunner,
): Promise<DeterministicResult> {
  if (!user) {
    return {
      reply:
        "Sign in to see your real order status. Grade only shows orders that belong to the signed-in account.",
      intent: "order_status",
      actions: [{ type: "login", label: "Sign in to view orders", href: "/login?next=/account", primary: true }],
      suggestions: [],
      filters: emptyFilters(message),
    };
  }
  const orderNumber =
    /\b(SG-[A-Z0-9]{2,}-[A-Z0-9]{2,})\b/i.exec(message)?.[1]?.toUpperCase() ??
    /\border\s+(?:id|number|#)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9_-]{5,})\b/i.exec(message)?.[1];
  if (orderNumber) {
    const result = await runner.run("get_order_status", { order_id: orderNumber });
    if (!result.ok) {
      return {
        reply: `I couldn't find an order matching ${orderNumber} on your account. Check the order number or open your account to see all your orders.`,
        intent: "order_status",
        actions: [{ type: "open_account", label: "Open your orders", href: "/account", primary: true }],
        suggestions: ["Show my order history"],
        filters: emptyFilters(message),
      };
    }
    const status = result.data as OrderStatusResult;
    const latestEvent = status.events[status.events.length - 1];
    return {
      reply: `Order ${status.orderNumber} is currently "${status.statusLabel.toLowerCase()}" (${status.status}). It has ${status.itemCount} ${status.itemCount === 1 ? "item" : "items"} totalling ${formatMinor(status.totalMinor, status.currency)}.${latestEvent ? ` Latest update: ${latestEvent.message}.` : ""}`,
      intent: "order_status",
      orders: [orderStatusToAssistantOrder(status)],
      actions: [{ type: "open_account", label: "Open your orders", href: "/account", primary: true }],
      suggestions: ["Show my order history", "Show girls dresses"],
      filters: emptyFilters(message),
    };
  }
  const listResult = await runner.run("list_user_orders", { limit: 5 });
  const orders = listResult.ok
    ? (listResult.data as ListUserOrdersResult).orders
    : [];
  if (orders.length === 0) {
    return {
      reply:
        "You don't have any orders yet. Once you complete checkout or place a demo order with Grade, it will appear here with its real status.",
      intent: "order_history",
      orders: [],
      actions: [{ type: "open_account", label: "Open your account", href: "/account" }],
      suggestions: ["Show warm jackets for boys", "Show girls dresses"],
      filters: emptyFilters(message),
    };
  }
  const detailed = await Promise.all(
    orders.slice(0, 3).map(async (order) => {
      try {
        return orderRecordToAssistantOrder(await getOrderForUser(user.id, order.id));
      } catch {
        return null;
      }
    }),
  );
  const assistantOrders = detailed.filter((order): order is AssistantOrder => Boolean(order));
  const latest = assistantOrders[0];
  return {
    reply: `You have ${orders.length} ${orders.length === 1 ? "order" : "orders"} in your account.${latest ? ` The most recent is ${latest.orderNumber}, currently "${latest.statusLabel.toLowerCase()}".` : ""}`,
    intent: "order_history",
    orders: assistantOrders,
    actions: [{ type: "open_account", label: "Open your orders", href: "/account", primary: true }],
    suggestions: latest ? [`Check status of order ${latest.orderNumber}`] : ["Show girls dresses"],
    filters: emptyFilters(message),
  };
}

async function deterministicShippingEstimate(
  message: string,
  runner: ToolRunner,
): Promise<DeterministicResult> {
  const identifier = extractProductIdentifier(message);
  let productId = identifier;
  let product: AssistantProduct | null = null;
  if (productId) {
    const detailResult = await runner.run("get_product_details", { product_id: productId });
    if (!detailResult.ok) {
      return {
        reply: `I couldn't find product ${productId} in the catalog.`,
        intent: "shipping_estimate",
        actions: [{ type: "open_search", label: "Browse the catalog", query: "fashion" }],
        suggestions: ["Show girls dresses"],
        filters: emptyFilters(message),
      };
    }
    const detail = detailResult.data as ProductDetailsResult;
    productId = detail.id;
    const card = await getProductBySlug(detail.slug);
    product = card ? detailToAssistantProduct(card, "Catalog item") : null;
  } else {
    const query = searchQueryFromShippingMessage(message);
    const found = await firstProductForQuery(runner, query);
    if (!found) {
      return {
        reply:
          "Tell me which product you want to ship and where, for example \"estimate shipping for sgf0015 to 560001\" or \"delivery estimate for the Girls Party Dress to Mumbai\".",
        intent: "shipping_estimate",
        actions: [{ type: "open_search", label: "Browse the catalog", query: "fashion" }],
        suggestions: ["Show girls dresses"],
        filters: emptyFilters(message),
      };
    }
    productId = found.id;
    product = found;
  }
  const destination = extractDestination(message);
  const result = await runner.run("estimate_shipping", {
    product_id: productId,
    destination,
  });
  if (!result.ok) {
    return {
      reply: `I could not estimate shipping: ${result.error ?? "unknown error"}.`,
      intent: "shipping_estimate",
      actions: [],
      suggestions: [],
      filters: emptyFilters(message),
    };
  }
  const estimate = result.data as {
    productName: string;
    quantity: number;
    zoneName: string;
    shippingMinor: number;
    totalMinor: number;
    minDays: number;
    maxDays: number;
    etaFrom: string;
    etaTo: string;
    freeShipping: boolean;
    freeShippingThresholdMinor: number | null;
    currency: string;
    ruleSource: string;
  };
  return {
    reply: `${estimate.productName} ships via ${estimate.zoneName} (${estimate.minDays}-${estimate.maxDays} days). Shipping is ${estimate.freeShipping ? "free" : formatMinor(estimate.shippingMinor, estimate.currency)}${!estimate.freeShipping && estimate.freeShippingThresholdMinor ? ` (free over ${formatMinor(estimate.freeShippingThresholdMinor, estimate.currency)})` : ""}. Estimated delivery ${estimate.etaFrom} to ${estimate.etaTo} for destination ${destination}.`,
    intent: "shipping_estimate",
    products: product ? [product] : [],
    actions: product
      ? [{ type: "open_product", label: "View product", href: `/products/${product.slug}`, primary: true }]
      : [],
    suggestions: product
      ? [`Place a demo order for ${product.id}`, `Check delivery to Mumbai for ${product.id}`]
      : ["Show warm jackets for boys"],
    filters: emptyFilters(message),
  };
}

const ORDER_STATUS_RE =
  /\b(order\s+status|status\s+of\s+(?:my\s+|the\s+)?order|where\s+is\s+my\s+(?:last\s+|recent\s+|latest\s+)?order|track\s+(?:my\s+|the\s+)?order|my\s+(?:last\s+|recent\s+|latest\s+)?orders?|order\s+history)\b/i;
const PLACE_ORDER_RE =
  /\b(?:place|create|make|confirm)\b[^.?!]{0,40}\border\b|\bdemo\s+order\b|\border\s+(?:this|that|it|one|now|the\s+first)\b|^\s*(?:order|buy)\s+/i;
const SHIPPING_RE =
  /\b(?:estimate\s+shipping|shipping\s+estimate|shipping\s+cost|delivery\s+estimate|delivery\s+time|estimated\s+delivery|delivery\s+charge|shipping\s+charge|how\s+long\s+.*(?:deliver|shipping|arrive)|when\s+will\s+.*(?:deliver|arrive)|eta\b|shipping\s+to|deliver\s+to)\b/i;

function detectDeterministicIntent(message: string): "place_order" | "order_status" | "shipping" | "product" {
  if (PLACE_ORDER_RE.test(message)) return "place_order";
  if (ORDER_STATUS_RE.test(message)) return "order_status";
  if (SHIPPING_RE.test(message)) return "shipping";
  return "product";
}

function baseResponse(partial: DeterministicResult, meta: {
  toolCalls: AssistantToolTrace[];
  aiGenerated: boolean;
  grounded: boolean;
}): AssistantResponse {
  return {
    reply: partial.reply,
    intent: partial.intent,
    grounded: meta.grounded,
    aiGenerated: meta.aiGenerated,
    products: partial.products ?? [],
    policies: [],
    orders: partial.orders ?? [],
    actions: partial.actions ?? [],
    suggestions: partial.suggestions ?? [],
    filters: partial.filters ?? null,
    conversationId: randomUUID(),
    agent: GRADE_IDENTITY,
    toolCalls: meta.toolCalls,
    retrieval: partial.retrieval ?? null,
  };
}

async function deterministicAgent(
  input: RunGradeAgentInput,
  runner: ToolRunner,
): Promise<AssistantResponse> {
  const message = input.message;
  const intent = detectDeterministicIntent(message);
  let partial: DeterministicResult;
  if (intent === "place_order") {
    partial = await deterministicPlaceOrder(message, input.user, runner);
  } else if (intent === "order_status") {
    partial = await deterministicOrderStatus(message, input.user, runner);
  } else if (intent === "shipping") {
    partial = await deterministicShippingEstimate(message, runner);
  } else {
    partial = await deterministicProductSearch(message, runner);
  }
  return baseResponse(partial, {
    toolCalls: runner.assistantTrace(),
    aiGenerated: false,
    grounded: true,
  });
}


/**
 * Optional LLM planning path: the configured provider (Ollama / OpenRouter /
 * NVIDIA NIM) proposes tool calls, Grade executes them
 * against the real database, then the final wording is validated against the
 * tool facts. Returns null on any failure so the deterministic loop handles it.
 */
async function llmAgent(
  input: RunGradeAgentInput,
  runner: ToolRunner,
  fetchImpl: typeof fetch,
): Promise<AssistantResponse | null> {
  const history = (input.history ?? []).slice(-8).map((entry) => ({
    role: entry.role,
    content: entry.content.slice(0, 2000),
  }));
  const messages: AgentChatMessage[] = [
    { role: "system", content: GRADE_SYSTEM_PROMPT },
    ...history,
    { role: "user", content: input.message.slice(0, 1000) },
  ];
  const collected: DeterministicResult[] = [];
  for (let step = 0; step < 4; step += 1) {
    const message = await chatWithAgentProvider(messages, GRADE_TOOL_DEFINITIONS, { fetchImpl });
    if (!message) return null;
    const calls = message.tool_calls ?? [];
    if (calls.length === 0) {
      if (!message.content || collected.length === 0) return null;
      // Use the deterministic reply built from tool data for strict grounding,
      // optionally replacing it with validated natural phrasing.
      const primary = collected[0]!;
      const facts = [primary.reply, ...collected.slice(1).map((item) => item.reply)].join("\n");
      const validated = validateGroundedReply(message.content, facts);
      return baseResponse(
        { ...primary, reply: validated ?? primary.reply },
        { toolCalls: runner.assistantTrace(), aiGenerated: validated !== null, grounded: true },
      );
    }
    messages.push({ role: "assistant", content: message.content ?? "", tool_calls: calls });
    for (const call of calls) {
      const name = call.function.name as GradeToolName;
      if (!(GRADE_TOOL_DEFINITIONS as readonly { function: { name: string } }[]).some((definition) => definition.function.name === name)) {
        messages.push({ role: "tool", tool_name: name, tool_call_id: call.id, content: JSON.stringify({ ok: false, error: "Unknown tool" }) });
        continue;
      }
      let args: Record<string, unknown> = {};
      try {
        args = typeof call.function.arguments === "string"
          ? (JSON.parse(call.function.arguments) as Record<string, unknown>)
          : call.function.arguments ?? {};
      } catch {
        args = {};
      }
      const result = await runner.run(name, args);
      messages.push({
        role: "tool",
        tool_name: name,
        tool_call_id: call.id,
        content: JSON.stringify(result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }).slice(0, 8_000),
      });
      const response = toolResultToDeterministic(name, result, input, args);
      if (response) collected.push(response);
    }
  }
  if (collected.length === 0) return null;
  return baseResponse(collected[0]!, {
    toolCalls: runner.assistantTrace(),
    aiGenerated: false,
    grounded: true,
  });
}

function toolResultToDeterministic(
  name: GradeToolName,
  result: ToolExecutionResult,
  input: RunGradeAgentInput,
  args: Record<string, unknown>,
): DeterministicResult | null {
  if (!result.ok) {
    return {
      reply: `I couldn't complete that request: ${result.error ?? "unknown error"}.`,
      intent: name === "place_demo_order" ? "order_placed" : "product_search",
      actions: [],
      suggestions: [],
      filters: emptyFilters(input.message),
    };
  }
  if (name === "search_products") {
    const data = result.data as {
      categoryPath: string | null;
      embeddingUsed: boolean;
      backend: "hybrid" | "lexical";
      products: AssistantProduct[];
    };
    const pathLabel = formatPath(data.categoryPath);
    const top = data.products[0];
    return {
      reply: data.products.length === 0
        ? "I couldn't find a matching product in the live catalog."
        : `I found ${data.products.length} ${data.products.length === 1 ? "option" : "options"}${pathLabel ? ` in ${pathLabel}` : ""} in the live catalog. Top pick: ${top!.name} at ${formatMinor(top!.priceMinor, top!.currency)}.`,
      intent: "product_search",
      products: data.products,
      actions: [{ type: "open_search", label: "See all matching products", query: input.message }],
      suggestions: [`Show girls dresses`],
      filters: emptyFilters(input.message),
      retrieval: { backend: data.backend, embeddingUsed: data.embeddingUsed, categoryPath: data.categoryPath },
    };
  }
  if (name === "place_demo_order") {
    const placed = result.data as PlaceDemoOrderResult;
    return {
      reply: `Demo order ${placed.orderNumber} is placed for ${placed.productName} (size ${placed.variantName}) ×${placed.quantity}. Status: ${placed.statusLabel.toLowerCase()} (demo_placed). Items ${formatMinor(placed.subtotalMinor, placed.currency)}, shipping ${placed.shippingMinor === 0 ? "free" : formatMinor(placed.shippingMinor, placed.currency)}, total ${formatMinor(placed.totalMinor, placed.currency)}. Estimated delivery ${placed.etaFrom} to ${placed.etaTo}. No payment was collected.`,
      intent: "order_placed",
      orders: [orderStatusToAssistantOrder({
        id: placed.orderId,
        orderNumber: placed.orderNumber,
        status: placed.status,
        statusLabel: placed.statusLabel,
        paymentStatus: null,
        totalMinor: placed.totalMinor,
        currency: placed.currency,
        createdAt: placed.placedAt,
        items: [{ name: placed.productName, variantName: placed.variantName, quantity: placed.quantity, totalMinor: placed.subtotalMinor }],
      })],
      actions: [{ type: "open_account", label: "View this order in your account", href: "/account", primary: true }],
      suggestions: [`Check status of order ${placed.orderNumber}`],
      filters: emptyFilters(input.message),
    };
  }
  if (name === "get_order_status") {
    const status = result.data as OrderStatusResult;
    return {
      reply: `Order ${status.orderNumber} is currently "${status.statusLabel.toLowerCase()}" (${status.status}). It has ${status.itemCount} ${status.itemCount === 1 ? "item" : "items"} totalling ${formatMinor(status.totalMinor, status.currency)}.`,
      intent: "order_status",
      orders: [orderStatusToAssistantOrder(status)],
      actions: [{ type: "open_account", label: "Open your orders", href: "/account", primary: true }],
      suggestions: ["Show my order history"],
      filters: emptyFilters(input.message),
    };
  }
  if (name === "list_user_orders") {
    const data = result.data as ListUserOrdersResult;
    const latest = data.orders[0];
    return {
      reply: data.orders.length === 0
        ? "You haven't placed any orders yet. Once you complete checkout or place a demo order with Grade, it will appear here with its real status."
        : `You have ${data.orders.length} ${data.orders.length === 1 ? "order" : "orders"} in your account.${latest ? ` The most recent is ${latest.orderNumber}, currently "${latest.statusLabel.toLowerCase()}" (${latest.status}), totalling ${formatMinor(latest.totalMinor, latest.currency)}.` : ""}`,
      intent: "order_history",
      orders: data.orders.map((order) => orderStatusToAssistantOrder({ ...order, paymentStatus: null })),
      actions: [{ type: "open_account", label: "Open your orders", href: "/account", primary: true }],
      suggestions: latest ? [`Check status of order ${latest.orderNumber}`] : ["Show girls dresses"],
      filters: emptyFilters(input.message),
    };
  }
  if (name === "estimate_shipping") {
    const estimate = result.data as Awaited<ReturnType<typeof import("./tools").estimateShippingTool>>;
    void args;
    return {
      reply: `${estimate.productName} ships via ${estimate.zoneName} (${estimate.minDays}-${estimate.maxDays} days). Shipping is ${estimate.freeShipping ? "free" : formatMinor(estimate.shippingMinor, estimate.currency)}. Estimated delivery ${estimate.etaFrom} to ${estimate.etaTo}.`,
      intent: "shipping_estimate",
      actions: [],
      suggestions: [`Place a demo order for ${estimate.productId}`],
      filters: emptyFilters(input.message),
    };
  }
  return null;
}

/** Runs Grade, the ShopGrade Concierge, with structured tool calling. */
export async function runGradeAgent(input: RunGradeAgentInput): Promise<AssistantResponse> {
  const context: GradeToolContext = { user: input.user };
  const runner = new ToolRunner(context);

  // Policy / cart / checkout / greeting questions reuse the existing grounded
  // deterministic policy engine; Grade adds its identity and tool trace.
  const parsed = parseAssistantQuery(input.message);
  if (["policy", "cart", "checkout", "greeting", "help"].includes(parsed.baseIntent)) {
    const legacy = await runAssistant({
      message: input.message,
      conversationId: input.conversationId,
      history: input.history,
      user: input.user,
      cart: input.cart,
    });
    return { ...legacy, agent: GRADE_IDENTITY, toolCalls: [], retrieval: null };
  }

  const useLlm = input.llmEnabled ?? isGradeLlmEnabled();
  if (useLlm) {
    try {
      const fetchImpl = input.fetchImpl ?? globalThis.fetch;
      const llmResponse = await llmAgent(input, runner, fetchImpl);
      if (llmResponse) return llmResponse;
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        "Grade LLM planning failed; using deterministic tool loop",
      );
    }
  }
  // Reset any partial trace from a failed LLM attempt before deterministic run.
  const freshRunner = new ToolRunner(context);
  return deterministicAgent(input, freshRunner);
}
