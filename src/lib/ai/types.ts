export type AssistantIntent =
  | "product_search"
  | "policy"
  | "order_status"
  | "order_history"
  | "order_placed"
  | "shipping_estimate"
  | "cart_help"
  | "checkout_help"
  | "greeting"
  | "help"
  | "clarification"
  | "smalltalk"
  | "fallback";

export interface AssistantProductVariant {
  id: string;
  name: string;
  sku: string;
  attributes: Record<string, string>;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  available: number;
  inStock: boolean;
}

export interface AssistantProduct {
  id: string;
  name: string;
  slug: string;
  brand: string;
  categoryName: string;
  categorySlug: string;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  currency: string;
  rating: number;
  reviewCount: number;
  image: string | null;
  imageAlt: string;
  catalogSource: string;
  purchasable: boolean;
  inStock: boolean;
  available: number;
  /** The variant selected for the request (matching size where possible). */
  variant: AssistantProductVariant | null;
  /** Active sizes available for apparel items, in display order. */
  availableSizes: string[];
  reasons: string[];
  href: string;
}

export interface AssistantPolicy {
  slug: string;
  title: string;
  category: string;
  href: string;
  heading: string | null;
  excerpt: string;
  updatedAt: string;
  /** Versioned knowledge metadata for the exact approved section cited. */
  docId?: string;
  version?: string;
  sectionId?: string | null;
  contentHash?: string;
  citationUrl?: string;
  effectiveDate?: string;
  approvalStatus?: string;
}

export interface AssistantOrderItem {
  name: string;
  variantName: string;
  quantity: number;
  totalMinor: number;
}

export interface AssistantOrder {
  id: string;
  orderNumber: string;
  status: string;
  statusLabel: string;
  paymentStatus: string | null;
  paymentStatusCode: string | null;
  totalMinor: number;
  currency: string;
  createdAt: string;
  itemCount: number;
  items: AssistantOrderItem[];
  href: string;
}

export type AssistantActionType =
  | "add_to_cart"
  | "open_product"
  | "open_cart"
  | "open_checkout"
  | "open_policy"
  | "open_search"
  | "open_account"
  | "login";

export interface AssistantAction {
  type: AssistantActionType;
  label: string;
  href?: string;
  productSlug?: string;
  variantId?: string;
  quantity?: number;
  query?: string;
  primary?: boolean;
}

export interface AssistantFilters {
  query?: string;
  categorySlug?: string;
  brand?: string;
  color?: string;
  gender?: "men" | "women";
  size?: string;
  minPriceMinor?: number;
  maxPriceMinor?: number;
  wantsCheapest?: boolean;
  wantsBestRated?: boolean;
  wantsReviews?: boolean;
}

export interface AssistantToolTrace {
  name: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

export interface AssistantAgentMeta {
  name: "Grade";
  title: "ShopGrade Concierge";
  icon: "grade";
}

export interface AssistantRetrievalMeta {
  backend: "hybrid" | "lexical" | "none";
  embeddingUsed: boolean;
  categoryPath: string | null;
}

export interface AssistantResponse {
  reply: string;
  intent: AssistantIntent;
  grounded: boolean;
  aiGenerated: boolean;
  products: AssistantProduct[];
  policies: AssistantPolicy[];
  orders: AssistantOrder[];
  actions: AssistantAction[];
  suggestions: string[];
  filters: AssistantFilters | null;
  conversationId: string;
  /** Optional constraints the assistant relaxed to show options. */
  relaxed?: { size?: boolean; budget?: boolean; gender?: boolean; brand?: boolean };
  /** Grade agent identity and structured tool-call trace. */
  agent?: AssistantAgentMeta;
  toolCalls?: AssistantToolTrace[];
  retrieval?: AssistantRetrievalMeta | null;
}

export interface AssistantHistoryMessage {
  role: "user" | "assistant";
  content: string;
}
