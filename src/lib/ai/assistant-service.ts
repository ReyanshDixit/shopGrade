import { randomUUID } from "node:crypto";
import { formatMinor } from "@/lib/money";
import {
  buildApprovedKnowledgeContext,
  excerptForKnowledgeHit,
} from "@/lib/ai/grade/knowledge";
import type { SessionUser } from "@/lib/auth/types";
import {
  CATEGORY_BROWSE_TERMS,
  describeParsedFilters,
  parseAssistantQuery,
  parseRefinement,
  toAssistantIntent,
  type ParsedAssistantQuery,
} from "@/lib/ai/query-parser";
import {
  productFactsForPrompt,
  searchCatalogForAssistant,
  type CatalogSearchRelaxed,
} from "@/lib/ai/catalog-search";
import {
  getOrderGrounding,
  orderStatusExplanation,
} from "@/lib/ai/order-grounding";
import {
  rewriteReplyWithLlm,
  type LlmRewriteOptions,
} from "@/lib/ai/llm";
import type {
  AssistantAction,
  AssistantFilters,
  AssistantHistoryMessage,
  AssistantIntent,
  AssistantOrder,
  AssistantPolicy,
  AssistantProduct,
  AssistantResponse,
} from "@/lib/ai/types";

export interface AssistantCartSummary {
  itemCount: number;
  subtotalMinor: number;
  totalMinor: number;
  currency: string;
  freeShippingRemainingMinor?: number;
}

export interface RunAssistantInput {
  message: string;
  conversationId?: string;
  history?: AssistantHistoryMessage[];
  user: SessionUser | null;
  cart?: AssistantCartSummary | null;
  llm?: LlmRewriteOptions;
  policyOnly?: boolean;
}

type AssistantDraft = Omit<AssistantResponse, "conversationId" | "intent" | "filters"> & {
  filters?: AssistantFilters | null;
};

const DEFAULT_SUGGESTIONS = [
  "Show me a T-shirt in size M under ₹8,000 with good reviews",
  "What is your refund timeline?",
  "Where is my last order?",
  "How do I use Cash on Delivery?",
];

const POLICY_SUGGESTIONS = [
  "What is your refund timeline?",
  "How long does delivery take?",
  "Do you offer Cash on Delivery?",
  "How do I return a wrong size?",
];

function formatRupees(minor: number, currency = "INR"): string {
  return formatMinor(minor, currency);
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function uniqueSuggestions(items: string[], exclude?: string): string[] {
  const skip = exclude?.trim().toLowerCase();
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const normalized = item.trim().toLowerCase();
    if (!item.trim() || normalized === skip || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(item);
  }
  return result.slice(0, 4);
}

/**
 * Resolves short follow-ups ("size L", "under 500", "show the highest rated
 * options") against the shopper's previous product question from the
 * client-supplied history. New messages override earlier sizes and budgets.
 */
export function resolveParsedQuery(
  message: string,
  history?: AssistantHistoryMessage[],
): ParsedAssistantQuery {
  const direct = parseAssistantQuery(message);
  if (!history || history.length === 0) return direct;
  if (direct.baseIntent !== "unknown" && direct.baseIntent !== "product") return direct;
  const normalizedMessage = message.trim().replace(/\s+/g, " ");
  const isFreshProduct =
    direct.baseIntent === "product" &&
    (direct.searchQuery.length > 0 || Boolean(direct.categorySlug));
  if (isFreshProduct) return direct;

  let previousIndex = -1;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const entry = history[index];
    if (entry.role !== "user") continue;
    const content = entry.content.trim();
    if (!content || content.toLowerCase() === normalizedMessage.toLowerCase()) continue;
    previousIndex = index;
    break;
  }
  if (previousIndex < 0) return direct;
  // Resolve the previous user turn against its own history first so chains of
  // refinements ("size L instead" -> "highest rated options") keep the product.
  const previous = resolveParsedQuery(
    history[previousIndex].content,
    history.slice(0, previousIndex),
  );
  if (previous.baseIntent !== "product") return direct;

  const apparelContext =
    previous.categorySlug === "fashion" || Boolean(previous.productType);
  const overrides = parseRefinement(message, apparelContext);
  if (!overrides) return direct;

  const wantsCheapest =
    overrides.wantsCheapest ?? (overrides.wantsBestRated ? false : previous.wantsCheapest);
  const wantsBestRated =
    overrides.wantsBestRated ?? (overrides.wantsCheapest ? false : previous.wantsBestRated);
  return {
    ...previous,
    // Keep the previous product wording as the retrieval query so the
    // refinement ("size L", "under ₹500", "cheaper ones") never erases the
    // product/category context from the search.
    raw: previous.raw,
    normalized: previous.normalized,
    size: overrides.size ?? previous.size,
    ...(overrides.budget
      ? {
          minPriceMinor: overrides.budget.minPriceMinor,
          maxPriceMinor: overrides.budget.maxPriceMinor,
        }
      : {}),
    wantsCheapest,
    wantsBestRated,
    wantsReviews: overrides.wantsReviews ?? previous.wantsReviews,
    wantsDeals: overrides.wantsDeals ?? previous.wantsDeals,
  };
}

export function filtersForParsed(parsed: ParsedAssistantQuery): AssistantFilters | null {
  if (parsed.baseIntent !== "product") return null;
  const filters: AssistantFilters = {};
  if (parsed.productType) filters.query = parsed.productType;
  else if (parsed.searchQuery && !CATEGORY_BROWSE_TERMS.has(parsed.searchQuery)) {
    filters.query = parsed.searchQuery;
  }
  if (parsed.categorySlug) filters.categorySlug = parsed.categorySlug;
  if (parsed.brand) filters.brand = parsed.brand;
  if (parsed.color) filters.color = parsed.color;
  if (parsed.gender) filters.gender = parsed.gender;
  if (parsed.size) filters.size = parsed.size;
  if (parsed.minPriceMinor !== undefined) filters.minPriceMinor = parsed.minPriceMinor;
  if (parsed.maxPriceMinor !== undefined) filters.maxPriceMinor = parsed.maxPriceMinor;
  if (parsed.wantsCheapest) filters.wantsCheapest = true;
  if (parsed.wantsBestRated) filters.wantsBestRated = true;
  if (parsed.wantsReviews) filters.wantsReviews = true;
  return filters;
}

function relaxedNotes(parsed: ParsedAssistantQuery, relaxed: CatalogSearchRelaxed): string[] {
  const notes: string[] = [];
  if (relaxed.size) {
    notes.push(
      `Size ${parsed.size} is not in stock for these matches, so I've included other available sizes.`,
    );
  }
  if (relaxed.budget) {
    notes.push("Nothing matched every filter inside that budget, so I've included options above it.");
  }
  if (relaxed.gender) {
    notes.push(
      `I couldn't find an exact ${parsed.gender === "men" ? "men's" : "women's"} match, so these are close options.`,
    );
  }
  if (relaxed.brand) {
    notes.push(`I couldn't match "${parsed.brand}" with the other filters, so these are similar options.`);
  }
  return notes;
}

function variantActionLabel(product: AssistantProduct): string {
  const variant = product.variant;
  if (!variant) return "Add to bag";
  if (variant.name === "Default") return "Add to bag";
  if (product.availableSizes.length > 1) return `Add size ${variant.name} to bag`;
  return "Add to bag";
}

function productSuggestions(
  parsed: ParsedAssistantQuery,
  hasResults: boolean,
  relaxed: CatalogSearchRelaxed,
): string[] {
  if (!hasResults) {
    return [
      "Show me a T-shirt under ₹8,000",
      "Show top-rated fashion picks under ₹1,000",
      "What is your return policy?",
    ];
  }
  const chips: string[] = [];
  if (parsed.size && !relaxed.size) {
    const next = parsed.size === "M" ? "L" : parsed.size === "L" ? "XL" : parsed.size === "S" ? "M" : "M";
    chips.push(`Show size ${next} instead`);
  }
  chips.push(parsed.wantsCheapest ? "Show the highest rated options" : "Show the cheapest option");
  chips.push("What is your return policy?");
  return uniqueSuggestions(chips, parsed.raw);
}

async function handleProductSearch(
  parsed: ParsedAssistantQuery,
  llm?: LlmRewriteOptions,
): Promise<AssistantDraft> {
  const search = await searchCatalogForAssistant(parsed);
  const products = search.products;
  const filters = filtersForParsed(parsed);
  const labels = describeParsedFilters(parsed);
  const labelText = labels.join(", ");
  const notes = relaxedNotes(parsed, search.relaxed);
  const actions: AssistantAction[] = [];

  if (products.length === 0) {
    const reply = `I couldn't find a purchasable, in-stock match in the ShopGrade catalog${
      labelText ? ` for ${labelText}` : ""
    }. Try a broader category or a higher budget — for example, "Show me a T-shirt under ₹8,000".`;
    return {
      reply,
      grounded: false,
      aiGenerated: false,
      products: [],
      policies: [],
      orders: [],
      actions: [
        { type: "open_search", label: "Browse all products", href: "/products", primary: true },
        { type: "open_policy", label: "Returns & exchanges", href: "/policies/returns" },
      ],
      suggestions: productSuggestions(parsed, false, search.relaxed),
      relaxed: undefined,
    };
  }

  const lines = products.map((product, index) => {
    const sizeText =
      product.availableSizes.length > 1
        ? product.variant
          ? ` · size ${product.variant.name} selected (${product.availableSizes.join("/")} in stock)`
          : ""
        : product.variant && product.variant.name !== "Default"
          ? ` · size ${product.variant.name} in stock`
          : "";
    return `${index + 1}. ${product.name} by ${product.brand} — ${formatRupees(
      product.priceMinor,
      product.currency,
    )} · ${product.rating.toFixed(1)}/5 from ${product.reviewCount.toLocaleString("en-IN")} ${
      product.reviewCount === 1 ? "review" : "reviews"
    }${sizeText}`;
  });
  const intro = [
    `I found ${search.totalMatches} grounded ${
      search.totalMatches === 1 ? "match" : "matches"
    } in the live ShopGrade catalog${labelText ? ` for ${labelText}` : ""}.`,
    ...notes,
  ].join(" ");
  const tail =
    search.totalMatches > products.length
      ? `Showing the top ${products.length}. Prices, ratings, reviews and stock come from the current catalog and can change in the bag.`
      : "Prices, ratings, reviews and stock come from the current catalog and can change in the bag.";
  const draftReply = `${intro}\n\n${lines.join("\n")}\n\n${tail}`;

  const top = products[0]!;
  if (top.variant && top.purchasable && top.variant.inStock) {
    actions.push({
      type: "add_to_cart",
      label: variantActionLabel(top),
      variantId: top.variant.id,
      productSlug: top.slug,
      quantity: 1,
      primary: true,
    });
  }
  actions.push({
    type: "open_product",
    label: "View top pick",
    href: top.href,
    primary: actions.length === 0,
  });

  const facts = [
    "CATALOG RESULTS (deterministic, already filtered and ranked):",
    labels.length ? `Requested filters: ${labelText}.` : "",
    ...notes,
    productFactsForPrompt(products),
    search.totalMatches > products.length
      ? `${search.totalMatches} matching products found; showing ${products.length}.`
      : `${search.totalMatches} matching products found.`,
  ]
    .filter(Boolean)
    .join("\n");

  const rewritten = await rewriteReplyWithLlm(
    {
      message: parsed.raw,
      intent: "product_search",
      facts,
      draftReply,
    },
    llm,
  );

  const relaxed =
    Object.values(search.relaxed).some(Boolean) ? search.relaxed : undefined;

  return {
    reply: rewritten.text,
    grounded: true,
    aiGenerated: rewritten.aiGenerated,
    products,
    policies: [],
    orders: [],
    actions,
    suggestions: productSuggestions(parsed, true, search.relaxed),
    filters,
    relaxed,
  };
}

async function handlePolicy(
  parsed: ParsedAssistantQuery,
  llm?: LlmRewriteOptions,
): Promise<AssistantDraft> {
  // Approved, versioned public policy sections only (ACL filtered before
  // retrieval); no private records or drafts are ever part of this index.
  const { context, citations, abstained } = await buildApprovedKnowledgeContext(parsed.raw, {
    limit: 2,
    roles: [],
    useSemantic: llm?.disabled ? false : undefined,
  });
  if (abstained || citations.length === 0) {
    return {
      reply:
        "I couldn't match that to a specific approved ShopGrade policy section, so I won't guess. I can answer questions about refunds, cancellations, returns and exchanges, shipping, payments, accounts, privacy, cookies, warranty and terms — or you can browse every policy document.",
      grounded: false,
      aiGenerated: false,
      products: [],
      policies: [],
      orders: [],
      actions: [
        { type: "open_policy", label: "Browse all policies", href: "/policies", primary: true },
        { type: "open_policy", label: "Read the FAQ", href: "/policies/faq" },
      ],
      suggestions: uniqueSuggestions(POLICY_SUGGESTIONS, parsed.raw),
    };
  }

  const topHit = citations[0]!;
  const top = topHit.chunk;
  const secondHit = citations[1];
  const topExcerpt = excerptForKnowledgeHit(topHit, parsed.raw);
  const lead = `Here's what the ShopGrade ${top.title} says under "${top.sectionHeading}":`;
  const draftReply = [
    lead,
    "",
    topExcerpt,
    "",
    `Source: ${top.title} — ${top.sectionHeading} (${top.citationUrl}, version ${top.version}, effective ${top.effectiveDate})`,
    ...(secondHit
      ? [
          `Also see: ${secondHit.chunk.title} — ${secondHit.chunk.sectionHeading} (${secondHit.chunk.citationUrl})`,
        ]
      : []),
  ].join("\n");

  const policies: AssistantPolicy[] = citations.map((hit) => ({
    slug: hit.chunk.slug,
    title: hit.chunk.title,
    category: hit.chunk.category,
    href: hit.chunk.citationUrl,
    heading: hit.chunk.sectionHeading,
    excerpt: excerptForKnowledgeHit(hit, parsed.raw),
    updatedAt: hit.chunk.updatedAt,
    docId: hit.chunk.docId,
    version: hit.chunk.version,
    sectionId: hit.chunk.sectionId,
    contentHash: hit.chunk.contentHash,
    citationUrl: hit.chunk.citationUrl,
    effectiveDate: hit.chunk.effectiveDate,
    approvalStatus: hit.chunk.approvalStatus,
  }));

  const actions: AssistantAction[] = citations.map((hit, index) => ({
    type: "open_policy",
    label: `${hit.chunk.title}: ${hit.chunk.sectionHeading}`,
    href: hit.chunk.citationUrl,
    primary: index === 0,
  }));

  const rewritten = await rewriteReplyWithLlm(
    {
      message: parsed.raw,
      intent: "policy",
      facts: `POLICY EXCERPTS FROM APPROVED SHOPGRADE POLICY DOCUMENTS:\n${context}`,
      draftReply,
    },
    llm,
  );

  return {
    reply: rewritten.text,
    grounded: true,
    aiGenerated: rewritten.aiGenerated,
    products: [],
    policies,
    orders: [],
    actions,
    suggestions: uniqueSuggestions(POLICY_SUGGESTIONS, parsed.raw),
  };
}

function orderItemSummary(order: AssistantOrder): string {
  const parts = order.items.slice(0, 3).map((item) => {
    const variant = item.variantName && item.variantName !== "Default" ? ` (${item.variantName})` : "";
    return `${item.name}${variant} ×${item.quantity}`;
  });
  if (order.items.length > 3) parts.push(`+${order.items.length - 3} more`);
  return parts.join(", ");
}

async function handleOrders(
  parsed: ParsedAssistantQuery,
  user: SessionUser | null,
): Promise<AssistantDraft> {
  const grounding = await getOrderGrounding(parsed, user);

  if (grounding.requiresLogin) {
    return {
      reply:
        "Please sign in to check your orders. I only read order history for the signed-in account, so I can't look up orders without a session. You can also read our shipping and refund policies for general timelines.",
      grounded: false,
      aiGenerated: false,
      products: [],
      policies: [],
      orders: [],
      actions: [
        {
          type: "login",
          label: "Sign in to view orders",
          href: `/login?next=${encodeURIComponent("/assistant")}`,
          primary: true,
        },
        { type: "open_policy", label: "Shipping policy", href: "/policies/shipping" },
        { type: "open_policy", label: "Refund policy", href: "/policies/refund" },
      ],
      suggestions: uniqueSuggestions(
        ["How long does delivery take?", "What is your refund timeline?", "How do I cancel an order?"],
        parsed.raw,
      ),
    };
  }

  const { orders } = grounding;
  const baseActions: AssistantAction[] = [
    { type: "open_account", label: "Open your orders", href: "/account", primary: true },
  ];

  if (orders.length === 0) {
    const reply = grounding.notFoundForUser
      ? `I couldn't find order ${parsed.orderNumber} in your account. Please check the order number, or open Your account to see every order placed while signed in. Orders placed as a guest are not linked to an account automatically.`
      : "You don't have any orders on this account yet. When you place an order while signed in, I can show its status and items here.";
    return {
      reply,
      grounded: true,
      aiGenerated: false,
      products: [],
      policies: [],
      orders: [],
      actions: [
        ...baseActions,
        { type: "open_search", label: "Browse products", href: "/products" },
        typePolicyAction("Shipping policy", "/policies/shipping"),
      ],
      suggestions: uniqueSuggestions(
        ["Show me a T-shirt under ₹8,000", "How long does delivery take?"],
        parsed.raw,
      ),
    };
  }

  if (parsed.orderScope === "all") {
    const lines = orders.map((order, index) => {
      const payment = order.paymentStatus ? ` · ${order.paymentStatus}` : "";
      return `${index + 1}. ${order.orderNumber} — ${order.statusLabel}${payment} — ${formatRupees(
        order.totalMinor,
        order.currency,
      )} — ${order.itemCount} ${order.itemCount === 1 ? "item" : "items"} — placed ${formatDate(order.createdAt)}`;
    });
    const reply = [
      `Here ${orders.length === 1 ? "is your most recent order" : `are your ${orders.length} most recent orders`} on this account:`,
      "",
      ...lines,
      "",
      "Open Your account → Orders for full item details, tracking and cancellation options.",
    ].join("\n");
    return {
      reply,
      grounded: true,
      aiGenerated: false,
      products: [],
      policies: [],
      orders,
      actions: baseActions,
      suggestions: uniqueSuggestions(
        ["Where is my last order?", "What is your refund timeline?", "How do I cancel an order?"],
        parsed.raw,
      ),
    };
  }

  const order = orders[0]!;
  const explanation = orderStatusExplanation(order.status, order.paymentStatusCode);
  const paymentText = order.paymentStatus ? ` Payment: ${order.paymentStatus}.` : "";
  const itemText = orderItemSummary(order);
  const detailText = orderScopeDetail(order, parsed);
  const reply = [
    `${detailText} is currently ${order.statusLabel}.${paymentText}`,
    "",
    `Placed on ${formatDate(order.createdAt)} · ${order.itemCount} ${
      order.itemCount === 1 ? "item" : "items"
    } · total ${formatRupees(order.totalMinor, order.currency)}${itemText ? ` · ${itemText}` : ""}.`,
    explanation ? `\n${explanation}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const actions: AssistantAction[] = [...baseActions];
  if (order.status === "PAYMENT_PENDING" && order.paymentStatus?.includes("Cash on Delivery")) {
    // COD orders are confirmed immediately, so this branch is defensive only.
  }
  if (["CANCELLED", "REFUNDED", "DELIVERED"].includes(order.status)) {
    actions.push(typePolicyAction("Refund policy", "/policies/refund"));
  } else {
    actions.push(typePolicyAction("Shipping & delivery policy", "/policies/shipping"));
  }

  return {
    reply,
    grounded: true,
    aiGenerated: false,
    products: [],
    policies: [],
    orders: [order],
    actions,
    suggestions: uniqueSuggestions(
      [
        "Where is my last order?",
        "Show my order history",
        "What is your refund timeline?",
        "How do I cancel an order?",
      ],
      parsed.raw,
    ),
  };
}

function orderScopeDetail(order: AssistantOrder, parsed: ParsedAssistantQuery): string {
  if (parsed.orderNumber) return `Order ${order.orderNumber}`;
  return `Your latest order ${order.orderNumber}`;
}

function typePolicyAction(label: string, href: string): AssistantAction {
  return { type: "open_policy", label, href };
}

function handleCartHelp(
  parsed: ParsedAssistantQuery,
  cart: AssistantCartSummary | null | undefined,
): AssistantDraft {
  const itemCount = cart?.itemCount ?? 0;
  if (cart && itemCount > 0) {
    const shippingNote =
      typeof cart.freeShippingRemainingMinor === "number"
        ? cart.freeShippingRemainingMinor > 0
          ? `Add ${formatRupees(cart.freeShippingRemainingMinor, cart.currency)} more to unlock free delivery (orders of ₹999+ ship free; below that delivery is ₹79).`
          : "Your bag qualifies for free delivery."
        : "";
    const reply = [
      `Your bag currently has ${itemCount} ${itemCount === 1 ? "item" : "items"} with a subtotal of ${formatRupees(
        cart.subtotalMinor,
        cart.currency,
      )} and an estimated total of ${formatRupees(cart.totalMinor, cart.currency)} including tax and delivery.`,
      shippingNote,
      "Open your bag to change quantities or remove items, then choose Checkout. Signed-in customers can use saved addresses; guests only need a valid email address.",
    ]
      .filter(Boolean)
      .join(" ");
    return {
      reply,
      grounded: true,
      aiGenerated: false,
      products: [],
      policies: [],
      orders: [],
      actions: [
        { type: "open_cart", label: "Open bag", href: "/cart", primary: true },
        { type: "open_checkout", label: "Go to checkout", href: "/checkout" },
        typePolicyAction("Shipping & delivery policy", "/policies/shipping"),
      ],
      suggestions: uniqueSuggestions(
        ["How do I checkout?", "What payment methods do you accept?", "How much is delivery?"],
        parsed.raw,
      ),
    };
  }

  return {
    reply:
      "Your bag is empty right now. Browse the catalog or ask me for a recommendation — for example, \"Show me a T-shirt in size M under ₹8,000\" — then choose Add to bag on any pick. Items you add stay in your bag for 30 days.",
    grounded: true,
    aiGenerated: false,
    products: [],
    policies: [],
    orders: [],
    actions: [
      { type: "open_search", label: "Browse products", href: "/products", primary: true },
      typePolicyAction("Shipping & delivery policy", "/policies/shipping"),
    ],
    suggestions: uniqueSuggestions(
      ["Show me a T-shirt under ₹8,000", "Show top-rated electronics under ₹2,000", "How do I checkout?"],
      parsed.raw,
    ),
  };
}

function handleCheckoutHelp(parsed: ParsedAssistantQuery): AssistantDraft {
  const reply = [
    "Checkout takes about a minute:",
    "1. Open your bag and confirm items, sizes and quantities.",
    "2. Choose Checkout, then sign in or continue as a guest with your email address.",
    "3. Enter your delivery address and select a payment method: Card via Stripe when configured, UPI via Razorpay when configured, or Cash on Delivery for eligible orders between ₹500 and ₹50,000.",
    "4. Place the order. Cash on Delivery orders are confirmed immediately; prepaid orders are confirmed once the payment gateway webhook succeeds.",
    "Delivery is free on orders of ₹999 or more after discounts and ₹79 below that. GST is estimated at 18% and shown before you pay.",
  ].join("\n");
  return {
    reply,
    grounded: true,
    aiGenerated: false,
    products: [],
    policies: [],
    orders: [],
    actions: [
      { type: "open_checkout", label: "Go to checkout", href: "/checkout", primary: true },
      typePolicyAction("Payments policy", "/policies/payments"),
      typePolicyAction("Shipping policy", "/policies/shipping"),
    ],
    suggestions: uniqueSuggestions(
      ["What payment methods do you accept?", "How much is delivery?", "Can I cancel my order?"],
      parsed.raw,
    ),
  };
}

function handleHelp(_parsed: ParsedAssistantQuery): AssistantDraft {
  return {
    reply: [
      "I'm the ShopGrade shopping assistant. I can:",
      "- Find products in the live catalog using natural language — size, budget, brand, category, deals, ratings and reviews.",
      "- Answer policy questions from ShopGrade's policy documents, with links to the exact section.",
      "- Show your own order status and order history when you're signed in.",
      "- Explain how to use your bag and checkout, including Card, UPI and Cash on Delivery.",
      "",
      "I ground product picks, policy answers and orders in ShopGrade data. I'll never show another customer's orders or ask for OTPs, UPI PINs or card details.",
    ].join("\n"),
    grounded: false,
    aiGenerated: false,
    products: [],
    policies: [],
    orders: [],
    actions: [{ type: "open_search", label: "Browse products", href: "/products" }],
    suggestions: DEFAULT_SUGGESTIONS,
  };
}

function handleGreeting(parsed: ParsedAssistantQuery): AssistantDraft {
  const name = parsed.normalized.includes("namaste") ? "Namaste" : "Hi";
  return {
    reply: `${name}! I'm the ShopGrade shopping assistant. Tell me what you're looking for — a product with a size and budget, a policy question, or your latest order status if you're signed in.`,
    grounded: false,
    aiGenerated: false,
    products: [],
    policies: [],
    orders: [],
    actions: [],
    suggestions: DEFAULT_SUGGESTIONS,
  };
}

function handleFallback(parsed: ParsedAssistantQuery): AssistantDraft {
  return {
    reply:
      "I can help with products in the ShopGrade catalog, policy questions, your own order status when signed in, and bag or checkout steps. Try asking for a product with a size and budget, or a policy topic like refunds, shipping or payments.",
    grounded: false,
    aiGenerated: false,
    products: [],
    policies: [],
    orders: [],
    actions: [
      { type: "open_policy", label: "Browse policies", href: "/policies" },
      { type: "open_search", label: "Browse products", href: "/products" },
    ],
    suggestions: uniqueSuggestions(DEFAULT_SUGGESTIONS, parsed.raw),
  };
}

/**
 * Deterministic assistant engine. Every product, policy citation and order in
 * the response is computed from grounded server-side data; the optional LLM can
 * only rewrite the reply wording.
 */
export async function runAssistant(input: RunAssistantInput): Promise<AssistantResponse> {
  const message = input.message.trim().replace(/\s+/g, " ").slice(0, 1000);
  const resolved = resolveParsedQuery(message, input.history);
  const parsed: ParsedAssistantQuery = input.policyOnly ? { ...resolved, baseIntent: "policy" } : resolved;
  const intent: AssistantIntent = toAssistantIntent(parsed);
  const conversationId = input.conversationId ?? randomUUID();

  let draft: AssistantDraft;
  switch (parsed.baseIntent) {
    case "product":
      draft = await handleProductSearch(parsed, input.llm);
      break;
    case "policy":
      draft = await handlePolicy(parsed, input.llm);
      break;
    case "order":
      draft = await handleOrders(parsed, input.user);
      break;
    case "cart":
      draft = handleCartHelp(parsed, input.cart);
      break;
    case "checkout":
      draft = handleCheckoutHelp(parsed);
      break;
    case "greeting":
      draft = handleGreeting(parsed);
      break;
    case "help":
      draft = handleHelp(parsed);
      break;
    default:
      draft = handleFallback(parsed);
      break;
  }

  return {
    ...draft,
    intent,
    filters: parsed.baseIntent === "product" ? filtersForParsed(parsed) : null,
    conversationId,
  };
}
