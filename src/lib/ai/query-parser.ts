import type { AssistantIntent } from "@/lib/ai/types";

export type { AssistantIntent };

export type AssistantBaseIntent =
  | "product"
  | "policy"
  | "order"
  | "cart"
  | "checkout"
  | "greeting"
  | "help"
  | "unknown";

export type RequestedSize = "XS" | "S" | "M" | "L" | "XL" | "XXL";

export interface ParsedAssistantQuery {
  raw: string;
  normalized: string;
  baseIntent: AssistantBaseIntent;
  /** Canonical catalog search term (for example "shirt" for "t-shirt"). */
  searchQuery: string;
  /** Additional fallback searches when the primary query is too narrow. */
  fallbackQueries: string[];
  categorySlug?: string;
  brand?: string;
  productType?: string;
  color?: string;
  gender?: "men" | "women";
  size?: RequestedSize;
  minPriceMinor?: number;
  maxPriceMinor?: number;
  wantsCheapest: boolean;
  wantsBestRated: boolean;
  wantsReviews: boolean;
  wantsDeals: boolean;
  orderNumber?: string;
  orderScope: "latest" | "all" | "specific";
  /** True when the user explicitly asks for a product action rather than just browsing. */
  wantsToBuy: boolean;
}

interface ProductSynonym {
  pattern: RegExp;
  query: string;
  categorySlug?: string;
  productType?: string;
  fallbacks?: string[];
}

const PRODUCT_SYNONYMS: ProductSynonym[] = [
  {
    pattern: /\b(t[-\s]?shirts?|tshirts?|tees?)\b/i,
    query: "shirt",
    categorySlug: "fashion",
    productType: "t-shirt",
    fallbacks: ["tshirt", "t-shirt"],
  },
  {
    pattern: /\b(polo\s+shirts?|polo)\b/i,
    query: "shirt",
    categorySlug: "fashion",
    productType: "shirt",
    fallbacks: ["polo"],
  },
  {
    pattern: /\b(shirts?|tops?|blouses?)\b/i,
    query: "shirt",
    categorySlug: "fashion",
    productType: "shirt",
  },
  {
    pattern: /\b(hoodies?|sweatshirts?)\b/i,
    query: "hoodie",
    categorySlug: "fashion",
    productType: "hoodie",
  },
  { pattern: /\b(sweaters?|cardigans?)\b/i, query: "sweater", categorySlug: "fashion" },
  { pattern: /\b(jackets?)\b/i, query: "jacket", categorySlug: "fashion" },
  {
    pattern: /\b(dresses?|gowns?)\b/i,
    query: "dress",
    categorySlug: "fashion",
    productType: "dress",
  },
  { pattern: /\b(jeans?)\b/i, query: "jeans", categorySlug: "fashion" },
  {
    pattern: /\b(trousers?|pants|chinos?)\b/i,
    query: "trouser",
    categorySlug: "fashion",
    fallbacks: ["pants", "trousers"],
  },
  {
    pattern: /\b(shorts?)\b/i,
    query: "shorts",
    categorySlug: "fashion",
    productType: "shorts",
  },
  {
    pattern: /\b(sneakers?|trainers?|shoes?|footwear|sandals?|heels?|loafers?|boots?)\b/i,
    query: "shoes",
    categorySlug: "fashion",
    fallbacks: ["sneakers", "trainers", "sandals", "shoes"],
  },
  {
    pattern: /\b(handbags?|backpacks?|bags?|luggage|suitcases?)\b/i,
    query: "bag",
    categorySlug: "fashion",
    fallbacks: ["handbag", "backpack", "luggage"],
  },
  {
    pattern: /\b(watches?|smartwatch(?:es)?|wristwatch)\b/i,
    query: "watch",
    categorySlug: "fashion",
  },
  {
    pattern: /\b(sunglasses?|eyewear)\b/i,
    query: "sunglasses",
    categorySlug: "fashion",
    fallbacks: ["glasses", "sunglass"],
  },
  {
    pattern: /\b(jewell?ery|earrings?|necklaces?|pendants?|bracelets?)\b/i,
    query: "jewelry",
    categorySlug: "fashion",
    fallbacks: ["earring", "necklace", "pendant", "bracelet"],
  },
  {
    pattern: /\b(headphones?|headsets?)\b/i,
    query: "headphones",
    categorySlug: "electronics",
    fallbacks: ["headphone", "headset"],
  },
  {
    pattern: /\b(earphones?|earbuds?|airpods?|tws)\b/i,
    query: "earphones",
    categorySlug: "electronics",
    fallbacks: ["earbuds", "earphone", "airpods", "headphones"],
  },
  {
    pattern: /\b(laptops?|macbooks?|notebook\s+computers?)\b/i,
    query: "laptop",
    categorySlug: "electronics",
    fallbacks: ["macbook", "notebook"],
  },
  {
    pattern: /\b(smartphones?|mobile\s+phones?|mobiles?|iphones?)\b/i,
    query: "smartphone",
    categorySlug: "electronics",
    fallbacks: ["iphone", "phone", "galaxy"],
  },
  {
    pattern: /\b(tablets?|ipads?)\b/i,
    query: "tablet",
    categorySlug: "electronics",
    fallbacks: ["ipad"],
  },
  {
    pattern: /\b(chargers?|charging\s+cables?|power\s+banks?|batter(?:y|ies)|adapters?|cables?)\b/i,
    query: "charger",
    categorySlug: "electronics",
    fallbacks: ["charging", "battery", "cable", "adapter"],
  },
  {
    pattern: /\b(cameras?|dslr|webcams?)\b/i,
    query: "camera",
    categorySlug: "electronics",
    fallbacks: ["webcam"],
  },
  {
    pattern: /\b(speakers?|soundbars?)\b/i,
    query: "speaker",
    categorySlug: "electronics",
    fallbacks: ["soundbar"],
  },
  {
    pattern: /\b(sofas?|couches?|sectionals?)\b/i,
    query: "sofa",
    categorySlug: "furniture",
    fallbacks: ["couch"],
  },
  {
    pattern: /\b(chairs?|seating|stools?|settee)\b/i,
    query: "chair",
    categorySlug: "furniture",
    fallbacks: ["seating", "settee"],
  },
  {
    pattern: /\b(tables?|desks?|consoles?|benches?|ottomans?|poufs?)\b/i,
    query: "table",
    categorySlug: "furniture",
    fallbacks: ["desk", "bench"],
  },
  {
    pattern: /\b(beds?|mattresses?|bedding|nightstands?)\b/i,
    query: "bed",
    categorySlug: "furniture",
    fallbacks: ["mattress", "nightstand"],
  },
  {
    pattern: /\b(rugs?|carpets?|dhurries?)\b/i,
    query: "rug",
    categorySlug: "home-decor",
    fallbacks: ["carpet"],
  },
  {
    pattern: /\b(lamps?|lighting|chandeliers?|sconces?|ceiling\s+lights?)\b/i,
    query: "lamp",
    categorySlug: "home-decor",
    fallbacks: ["light", "lighting", "chandelier"],
  },
  {
    pattern: /\b(wall\s+art|wall\s+decor|paintings?|posters?|frames?)\b/i,
    query: "wall art",
    categorySlug: "home-decor",
    productType: "wall art",
    fallbacks: ["wall decor", "art"],
  },
  {
    pattern: /\b(mirrors?|vases?|cushions?|curtains?|decor)\b/i,
    query: "decor",
    categorySlug: "home-decor",
    fallbacks: ["mirror", "vase", "curtain", "cushion"],
  },
  {
    pattern: /\b(cookware|pans?|pots?|skillets?|kettles?|kitchen|utensils?)\b/i,
    query: "kitchen",
    categorySlug: "home-kitchen",
    fallbacks: ["cookware", "pan", "pot", "kettle"],
  },
  {
    pattern: /\b(mugs?|bottles?|drinkware|tumblers?|flasks?)\b/i,
    query: "tumbler",
    categorySlug: "home-kitchen",
    fallbacks: ["mug", "bottle"],
  },
  {
    pattern: /\b(coffee|tea|snacks?|chocolate|grocer(?:y|ies)|food|pantry|cereal|rice|oils?)\b/i,
    query: "coffee",
    categorySlug: "grocery",
    fallbacks: ["tea", "snack", "grocery", "chocolate"],
  },
  {
    pattern: /\b(skincare|moisturi[sz]er|face\s+wash|serum|lotion|sunscreen)\b/i,
    query: "skincare",
    categorySlug: "beauty-personal-care",
    fallbacks: ["lotion", "cream", "face wash"],
  },
  {
    pattern: /\b(makeup|lipstick|mascara|eyeshadow|cosmetics?|beauty|grooming|perfume|fragrance|shampoo|soap)\b/i,
    query: "beauty",
    categorySlug: "beauty-personal-care",
    fallbacks: ["makeup", "perfume", "shampoo"],
  },
  {
    pattern: /\b(vitamins?|supplements?|protein|wellness|health)\b/i,
    query: "vitamin",
    categorySlug: "health-wellness",
    fallbacks: ["supplement", "protein"],
  },
  {
    pattern: /\b(yoga|dumbbells?|gym|fitness|sports?|outdoor|camping|cricket|football)\b/i,
    query: "fitness",
    categorySlug: "sports-fitness",
    fallbacks: ["yoga", "gym", "dumbbell", "cricket"],
  },
  {
    pattern: /\b(pet|dog|cat|puppy|kitten|litter)\b/i,
    query: "pet",
    categorySlug: "pet-supplies",
    fallbacks: ["dog", "cat"],
  },
  {
    pattern: /\b(books?|stationery|pens?|pencils?|journals?)\b/i,
    query: "book",
    categorySlug: "books-stationery",
    fallbacks: ["notebook", "pen", "journal"],
  },
  {
    pattern: /\b(car|bike|automotive|motorcycle|vehicle)\b/i,
    query: "car",
    categorySlug: "automotive",
  },
  {
    pattern: /\b(drill|hammer|tools?|hardware|screwdriver|wrench|spanner|pliers?)\b/i,
    query: "tool",
    categorySlug: "tools-hardware",
    fallbacks: ["drill", "hammer"],
  },
];

const CATEGORY_WORDS: Array<[RegExp, string, string]> = [
  [/\b(electronics?|gadgets?|tech)\b/i, "electronics", "electronics"],
  [/\b(fashion|apparel|clothing|clothes)\b/i, "fashion", "fashion"],
  [/\b(furniture)\b/i, "furniture", "furniture"],
  [/\b(home\s*(?:&|and)?\s*decor|decor)\b/i, "home-decor", "decor"],
  [/\b(home\s*(?:&|and)?\s*kitchen|kitchenware)\b/i, "home-kitchen", "kitchen"],
  [/\b(grocery|groceries)\b/i, "grocery", "grocery"],
  [/\b(beauty|personal\s*care)\b/i, "beauty-personal-care", "beauty"],
  [/\b(health|wellness)\b/i, "health-wellness", "vitamin"],
  [/\b(sports|fitness|outdoor)\b/i, "sports-fitness", "fitness"],
  [/\b(pet\s*supplies|pet)\b/i, "pet-supplies", "pet"],
  [/\b(books?|stationery)\b/i, "books-stationery", "book"],
  [/\b(automotive)\b/i, "automotive", "car"],
  [/\b(tools?|hardware)\b/i, "tools-hardware", "tool"],
];

/** Category-level browsing words where matching product names is not required. */
export const CATEGORY_BROWSE_TERMS = new Set(CATEGORY_WORDS.map(([, , query]) => query));

const COLORS = [
  "black", "white", "blue", "red", "green", "brown", "grey", "gray", "pink",
  "yellow", "beige", "purple", "navy", "gold", "silver", "orange", "multicolor", "multicolour",
];

const KNOWN_BRANDS = [
  "apple", "samsung", "nike", "puma", "rolex", "sony", "boat", "oneplus", "oppo",
  "vivo", "realme", "lenovo", "dell", "asus", "huawei", "beats", "prada", "gucci",
  "dior", "chanel", "calvin klein", "iwc", "longines", "gigabyte", "amazonbasics",
  "amazon", "olay", "vaseline", "essence", "rivet", "furniture co", "find.", "red wagon",
];

const POLICY_KEYWORDS =
  /\b(policy|policies|refund|refunds|return|returns|exchange|cancel|cancellation|shipping|delivery|deliver|warranty|guarantee|privacy|terms|cookies?|faq|payment|payments|cod|cash on delivery|upi|razorpay|stripe|gst|tax|taxes|invoice|password|verification|verify|resend|delete account|account deletion|support|contact)\b/i;

const POLICY_QUESTION =
  /\b(policy|policies|how|what|when|where|can i|do you|does|is there|are there|timeline|long|cost|fee|fees|charge|charges|available|accept|allowed|eligible|process|rules?|window|cover|covered|much|many|after|within|days?|international|india|want|need|status|pending|failed|not received|problem|issue|wrong|damaged|help|kab|kitne\s+din|kitne\s+paise|milega|milegi|wapas|paise|paisa|kaise|kahan|hoti\s+hai|hota\s+hai|lagenge|lagta\s+hai)\b/i;

const ORDER_NUMBER_PATTERN = /\bsg-[a-z0-9]{3,}-[a-z0-9]{3,}\b/i;

function parseMoneyToken(raw: string): number | null {
  const normalized = raw.replace(/,/g, "").trim().toLowerCase();
  const match = /^([0-9]+(?:\.[0-9]+)?)(k)?$/.exec(normalized);
  if (!match) return null;
  const base = Number(match[1]);
  if (!Number.isFinite(base) || base < 0) return null;
  const value = match[2] ? base * 1000 : base;
  return Math.round(value * 100);
}

function extractBudget(text: string): { minPriceMinor?: number; maxPriceMinor?: number } {
  const currency = "(?:₹|rs\\.?|inr|rupees?)?\\s*";
  const between = new RegExp(
    `(?:between|from)\\s+${currency}([0-9][0-9,]*(?:\\.\\d+)?k?)\\s*(?:and|to|-)\\s*${currency}([0-9][0-9,]*(?:\\.\\d+)?k?)`,
    "i",
  ).exec(text);
  if (between) {
    const low = parseMoneyToken(between[1]!);
    const high = parseMoneyToken(between[2]!);
    if (low !== null && high !== null) {
      return { minPriceMinor: Math.min(low, high), maxPriceMinor: Math.max(low, high) };
    }
  }
  const dashRange = new RegExp(
    `(?:^|\\s)${currency}([0-9][0-9,]{1,}(?:\\.\\d+)?k?)\\s*(?:-|–|to)\\s*${currency}([0-9][0-9,]{1,}(?:\\.\\d+)?k?)(?:\\s|$|[.,?])`,
    "i",
  ).exec(text);
  if (dashRange && !/size|fit/i.test(text.slice(Math.max(0, dashRange.index - 12), dashRange.index + 4))) {
    const low = parseMoneyToken(dashRange[1]!);
    const high = parseMoneyToken(dashRange[2]!);
    if (low !== null && high !== null && low >= 5000 && high >= low) {
      return { minPriceMinor: low, maxPriceMinor: high };
    }
  }
  const maxMatch = new RegExp(
    `(?:under|below|less than|max(?:imum)?(?:\\s+of)?|up\\s*to|upto|within|budget(?:\\s+(?:is|of|around))?|<=|≤)\\s*${currency}([0-9][0-9,]*(?:\\.\\d+)?k?)`,
    "i",
  ).exec(text);
  const aroundMatch = new RegExp(
    `(?:around|about|approx(?:imately)?|near)\\s*${currency}([0-9][0-9,]*(?:\\.\\d+)?k?)(?!\\s*(?:%|percent|inch|cm|gb|ml|kg|days?|hours?))`,
    "i",
  ).exec(text);
  const minMatch = new RegExp(
    `(?:above|over|more than|at least|min(?:imum)?(?:\\s+of)?)\\s*${currency}([0-9][0-9,]*(?:\\.\\d+)?k?)`,
    "i",
  ).exec(text);
  const hinglishMax = new RegExp(
    `${currency}([0-9][0-9,]*(?:\\.\\d+)?k?)\\s*(?:se\\s+kam|se\\s+neeche|se\\s+nice|ke\\s+andar|ke\\s+andhar|tak)`,
    "i",
  ).exec(text);

  const result: { minPriceMinor?: number; maxPriceMinor?: number } = {};
  if (!maxMatch && hinglishMax) {
    const max = parseMoneyToken(hinglishMax[1]!);
    if (max !== null && max >= 10000) result.maxPriceMinor = max;
  }
  if (maxMatch) {
    const max = parseMoneyToken(maxMatch[1]!);
    if (max !== null && max >= 10000) result.maxPriceMinor = max;
  } else if (aroundMatch) {
    const center = parseMoneyToken(aroundMatch[1]!);
    if (center !== null && center >= 10000) {
      result.minPriceMinor = Math.round(center * 0.8);
      result.maxPriceMinor = Math.round(center * 1.2);
    }
  }
  if (minMatch) {
    const min = parseMoneyToken(minMatch[1]!);
    if (min !== null && min >= 10000) result.minPriceMinor = min;
  }
  return result;
}

function extractSize(text: string, apparelContext: boolean): RequestedSize | undefined {
  const normalize = (raw: string): RequestedSize | undefined => {
    const value = raw.toLowerCase().trim();
    if (value === "small" || value === "s") return "S";
    if (value === "medium" || value === "m" || value === "med") return "M";
    if (value === "large" || value === "l" || value === "lg") return "L";
    if (value === "extra large" || value === "extra-large" || value === "xl") return "XL";
    if (value === "xxl" || value === "2xl" || value === "extra extra large") return "XXL";
    if (value === "xs" || value === "extra small" || value === "extra-small") return "XS";
    return undefined;
  };
  const explicit =
    /\b(?:size|fit)\s*(?:is|:|-)?\s*(xxs|xs|s|m|l|xl|xxl|2xl|3xl|small|medium|large|extra[-\s]?small|extra[-\s]?large)\b/i.exec(
      text,
    );
  if (explicit) return normalize(explicit[1]!);
  const reverse = /\b(xxs|xs|s|m|l|xl|xxl|2xl|3xl)\s*(?:size|fit)\b/i.exec(text);
  if (reverse) return normalize(reverse[1]!);
  const alpha = /\b(xxs|xs|xl|xxl|2xl|3xl)\b/i.exec(text);
  if (alpha) return normalize(alpha[1]!);
  if (apparelContext) {
    const word = /\b(small|medium|large|extra[-\s]?large)\b/i.exec(text);
    if (word) return normalize(word[1]!);
  }
  return undefined;
}

function extractColor(text: string): string | undefined {
  for (const color of COLORS) {
    if (new RegExp(`\\b${color}\\b`, "i").test(text)) {
      return color === "gray" ? "grey" : color === "multicolour" ? "multicolor" : color;
    }
  }
  return undefined;
}

function extractBrand(text: string): string | undefined {
  const explicit = /\b(?:by|from|brand(?:ed)?)\s+([a-z][a-z&.'-]*(?:\s+[a-z][a-z&.'-]*)?)/i.exec(text);
  if (explicit) {
    const candidate = explicit[1]!.trim().toLowerCase();
    if (
      !/^(under|below|the|my|you|your|me|a|an|in|india|size|small|medium|large|above|over|between)$/.test(
        candidate,
      )
    ) {
      return candidate;
    }
  }
  for (const brand of KNOWN_BRANDS) {
    if (
      new RegExp(
        `(?:^|\\s)${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$|[,.!?])`,
        "i",
      ).test(text)
    ) {
      return brand;
    }
  }
  return undefined;
}

function detectOrderIntent(normalized: string): {
  matched: boolean;
  orderNumber?: string;
  orderScope: "latest" | "all" | "specific";
} {
  const orderNumber = ORDER_NUMBER_PATTERN.exec(normalized)?.[0]?.toUpperCase();
  if (orderNumber) return { matched: true, orderNumber, orderScope: "specific" };

  const historyPattern =
    /\b(order history|past orders?|previous orders?|recent orders?|all (?:my |of my )?orders|my orders|list (?:my |all )?orders|what did i (?:buy|order|purchase)|purchase history|ordered before|order list|show (?:me )?(?:my |all )?orders)\b/i;
  const latestPattern =
    /\b(?:my|the)\s+(?:last|latest|recent|previous|current)\s+orders?\b|\b(?:last|latest|recent|previous|current)\s+order\b|^\s*(?:my|the)\s+orders?\s*[?.!]*$|\border\s+(?:status|tracking|update|details?)\b|\btrack\s+(?:my\s+|the\s+)?(?:order|parcel|package|shipment)\b|\bwhere(?:'s| is| are)\s+my\s+(?:order|parcel|package|delivery)\b|\b(?:did|has)\s+my\s+order\b|\b(?:status|track(?:ing)?|update)\s+(?:of|on|for)\s+(?:my\s+|the\s+)?order\b|\border\s+number\b|\bwhat happened to my order\b/i;
  if (historyPattern.test(normalized)) return { matched: true, orderScope: "all" };
  if (latestPattern.test(normalized)) {
    const wantsSeveral =
      /\b(?:last|latest|recent)\s+(?:\d+|two|three|four|five|2|3|4|5)\s+orders?\b/i.test(
        normalized,
      ) || /\b(?:order history|past orders?|recent orders?|all (?:my )?orders|my orders)\b/i.test(normalized);
    return { matched: true, orderScope: wantsSeveral ? "all" : "latest" };
  }
  return { matched: false, orderScope: "latest" };
}

export function detectPolicyQuestion(message: string): boolean {
  const normalized = message.toLowerCase().trim();
  if (!POLICY_KEYWORDS.test(normalized)) return false;
  if (
    /\b(policy|policies|refund policy|return policy|shipping policy|privacy policy|terms of service|cookie policy|warranty policy|terms and conditions|faq)\b/i.test(
      normalized,
    )
  ) {
    return true;
  }
  return POLICY_QUESTION.test(normalized);
}

function parseProductMatch(normalized: string): {
  synonym: ProductSynonym | null;
  matchedText: string;
} {
  for (const synonym of PRODUCT_SYNONYMS) {
    const match = synonym.pattern.exec(normalized);
    if (match) return { synonym, matchedText: match[0] };
  }
  return { synonym: null, matchedText: "" };
}

export interface RefinementOverrides {
  size?: RequestedSize;
  budget?: { minPriceMinor?: number; maxPriceMinor?: number };
  wantsCheapest?: boolean;
  wantsBestRated?: boolean;
  wantsReviews?: boolean;
  wantsDeals?: boolean;
}

/**
 * Extracts follow-up refinements ("size L", "under 1000", "cheaper ones",
 * "show the highest rated options") that adjust a previous product query
 * instead of starting a new one.
 */
export function parseRefinement(
  message: string,
  apparelContext: boolean,
): RefinementOverrides | null {
  const normalized = message.toLowerCase().trim();
  const size = extractSize(normalized, apparelContext);
  const budget = extractBudget(normalized);
  const hasBudget = budget.minPriceMinor !== undefined || budget.maxPriceMinor !== undefined;
  const cheapest = /\b(cheap(?:er|est)?|lowest\s+price|best\s+price|lowest\s+cost|most\s+affordable|budget[-\s]?friendly|lowers?t|sasta|sasti|kam\s+daam)\b/i.test(
    normalized,
  );
  const bestRated = /\b(best[-\s]?rated|top[-\s]?rated|highest[-\s]?rated|highest\s+rating|best\s+rating|better\s+rated|top\s+quality|best\s+quality|accha|achha)\b/i.test(
    normalized,
  );
  const reviews = /\b(reviews?|ratings?|rated|rating|stars?)\b/i.test(normalized);
  const deals = /\b(deals?|discount(?:ed)?|sale|offer|off)\b/i.test(normalized);

  if (!size && !hasBudget && !cheapest && !bestRated && !reviews && !deals) return null;

  const overrides: RefinementOverrides = {};
  if (size) overrides.size = size;
  if (hasBudget) overrides.budget = budget;
  if (cheapest) overrides.wantsCheapest = true;
  if (bestRated) overrides.wantsBestRated = true;
  if (reviews) overrides.wantsReviews = true;
  if (deals) overrides.wantsDeals = true;
  return overrides;
}

function hasSizeOrBudgetRefinement(normalized: string): boolean {
  return (
    /\b(size|fit|small|medium|large|xl|xxl)\b/i.test(normalized) ||
    /(?:under|below|less than|max|up\s*to|upto|within|budget|between|above|over|at least|se\s+kam|ke\s+andar|tak|cheap(?:est)?|lowest price|best price|discount|deal)/i.test(
      normalized,
    ) ||
    /(?:₹|rs\.?|inr)\s*\d/i.test(normalized)
  );
}

export function parseAssistantQuery(message: string): ParsedAssistantQuery {
  const raw = message.trim().replace(/\s+/g, " ");
  const normalized = raw.toLowerCase();
  const base: ParsedAssistantQuery = {
    raw,
    normalized,
    baseIntent: "unknown",
    searchQuery: "",
    fallbackQueries: [],
    wantsCheapest: false,
    wantsBestRated: false,
    wantsReviews: false,
    wantsDeals: false,
    orderScope: "latest",
    wantsToBuy:
      /\b(add|buy|purchase|order|get|show|find|recommend|suggest|need|want|looking for|search|give me|dikhao|chahiye)\b/i.test(
        normalized,
      ),
  };

  if (
    /^(hi|hello|hey|namaste|namaskar|hola|good\s+(?:morning|afternoon|evening))(?:[\s,]+(?:there|shopgrade|team))?[\s!.,]*$/i.test(
      normalized,
    )
  ) {
    return { ...base, baseIntent: "greeting" };
  }
  if (
    /^(help|what can you do|how can you help|what do you do|who are you|how does (?:this|the) assistant work)[\s?.!]*$/i.test(
      normalized,
    )
  ) {
    return { ...base, baseIntent: "help" };
  }

  if (
    /\b(how (?:do|can|to) (?:i )?(?:add|put|place).*(?:bag|cart)|add (?:it|this|that|them|the item)?\s*to (?:my )?(?:bag|cart)|open (?:my |the )?(?:bag|cart)|view (?:my |the )?(?:bag|cart)|go to (?:my |the )?(?:bag|cart)|show (?:me )?(?:my |the )?(?:bag|cart)|what(?:'s| is) in my (?:bag|cart)|bag (?:mein|me) (?:dal|add))\b/i.test(
      normalized,
    )
  ) {
    return { ...base, baseIntent: "cart" };
  }
  if (
    /\b(how (?:do|can|to) (?:i )?checkout|how to place (?:an )?order|how (?:do|can) i (?:pay|place (?:an )?order|buy)|checkout (?:kaise|help|problem|not working)|can'?t checkout|cannot checkout|finish (?:my )?order|payment methods?|which payments? (?:do you accept|are accepted)|what payment methods?)\b/i.test(
      normalized,
    ) &&
    !detectPolicyQuestion(normalized)
  ) {
    return { ...base, baseIntent: "checkout" };
  }

  const order = detectOrderIntent(normalized);
  if (order.matched) {
    return {
      ...base,
      baseIntent: "order",
      orderNumber: order.orderNumber,
      orderScope: order.orderScope,
    };
  }

  const product = parseProductMatch(normalized);
  if (product.synonym) {
    return buildProductQuery(base, product.synonym, normalized);
  }

  // Policy questions that are not about a specific product.
  if (detectPolicyQuestion(normalized)) {
    return { ...base, baseIntent: "policy" };
  }

  // Category-only browsing (for example "show me electronics under 2000").
  for (const [pattern, slug, query] of CATEGORY_WORDS) {
    if (pattern.test(normalized)) {
      const budget = extractBudget(normalized);
      const apparelContext = slug === "fashion";
      return {
        ...base,
        baseIntent: "product",
        categorySlug: slug,
        searchQuery: query,
        size: extractSize(normalized, apparelContext),
        color: extractColor(normalized),
        ...budget,
        wantsCheapest:
          /\b(cheap(?:est)?|lowest\s+price|best\s+price|most\s+affordable|budget[-\s]?friendly)\b/i.test(
            normalized,
          ),
        wantsBestRated: /\b(best|top[-\s]?rated|highest[-\s]?rated|best[-\s]?rated|highest\s+rating)\b/i.test(
          normalized,
        ),
        wantsReviews: /\b(reviews?|ratings?)\b/i.test(normalized),
        wantsDeals: /\b(deals?|discount|sale|offer)\b/i.test(normalized),
      };
    }
  }

  // Generic product phrasing without a known category ("best product under 500").
  const generic =
    /\b(products?|items?|something|anything|gifts?|recommend|suggest|buy|shop|find|show me|options?)\b/i.test(
      normalized,
    );
  if (generic || (hasSizeOrBudgetRefinement(normalized) && /\b(show|find|give|need|want|list)\b/i.test(normalized))) {
    const budget = extractBudget(normalized);
    return {
      ...base,
      baseIntent: "product",
      searchQuery: "",
      ...budget,
      wantsCheapest:
        /\b(cheap(?:est)?|lowest\s+price|best\s+price|most\s+affordable|budget[-\s]?friendly)\b/i.test(
          normalized,
        ),
      wantsBestRated: /\b(best|top[-\s]?rated|highest[-\s]?rated|good\s+reviews?|reviews?|ratings?)\b/i.test(
        normalized,
      ),
      wantsReviews: /\b(reviews?|ratings?)\b/i.test(normalized),
      wantsDeals: /\b(deals?|discount|sale|offer)\b/i.test(normalized),
    };
  }

  return base;
}

function buildProductQuery(
  base: ParsedAssistantQuery,
  synonym: ProductSynonym,
  normalized: string,
): ParsedAssistantQuery {
  const budget = extractBudget(normalized);
  const apparelContext = synonym.categorySlug === "fashion" || Boolean(synonym.productType);
  const size = extractSize(normalized, apparelContext);
  const color = extractColor(normalized);
  const brand = extractBrand(normalized);
  const gender = /\b(women'?s?|womens|ladies|female|girls?)\b/i.test(normalized)
    ? "women"
    : /\b(men'?s?|mens|gents?|male|boys?)\b/i.test(normalized)
      ? "men"
      : undefined;
  const wantsCheapest =
    /\b(cheap(?:est)?|lowest\s+price|best\s+price|lowest\s+cost|most\s+affordable|budget[-\s]?friendly|sasta|sasti|kam\s+daam)\b/i.test(
      normalized,
    );
  const wantsBestRated =
    /\b(best|top[-\s]?rated|highest[-\s]?rated|best[-\s]?rated|top\s+quality|best\s+quality|highest\s+rating|accha|achha|best\s+value|value\s+for\s+money|good\s+reviews?)\b/i.test(
      normalized,
    );
  const wantsReviews = /\b(reviews?|ratings?|rated|rating|stars?)\b/i.test(normalized);
  const wantsDeals = /\b(deals?|discount|sale|offer|off)\b/i.test(normalized);
  return {
    ...base,
    baseIntent: "product",
    searchQuery: synonym.query,
    fallbackQueries: synonym.fallbacks ?? [],
    categorySlug: synonym.categorySlug,
    brand,
    productType: synonym.productType,
    color,
    gender,
    size,
    ...budget,
    wantsCheapest,
    wantsBestRated,
    wantsReviews,
    wantsDeals,
  };
}

export function toAssistantIntent(parsed: ParsedAssistantQuery): AssistantIntent {
  switch (parsed.baseIntent) {
    case "product":
      return "product_search";
    case "policy":
      return "policy";
    case "order":
      return parsed.orderScope === "all" ? "order_history" : "order_status";
    case "cart":
      return "cart_help";
    case "checkout":
      return "checkout_help";
    case "greeting":
      return "greeting";
    case "help":
      return "help";
    default:
      return "fallback";
  }
}

/** Human-readable filter summary used in deterministic replies and LLM grounding. */
export function describeParsedFilters(parsed: ParsedAssistantQuery): string[] {
  const parts: string[] = [];
  if (parsed.productType) parts.push(parsed.productType);
  else if (parsed.searchQuery && !CATEGORY_BROWSE_TERMS.has(parsed.searchQuery)) {
    parts.push(parsed.searchQuery);
  }
  if (parsed.gender) parts.push(parsed.gender === "men" ? "men's" : "women's");
  if (parsed.size) parts.push(`size ${parsed.size}`);
  if (parsed.color) parts.push(parsed.color);
  if (parsed.brand) parts.push(parsed.brand);
  const rupees = (minor: number) => Math.round(minor / 100).toLocaleString("en-IN");
  if (parsed.minPriceMinor && parsed.maxPriceMinor) {
    parts.push(`₹${rupees(parsed.minPriceMinor)}–₹${rupees(parsed.maxPriceMinor)}`);
  } else if (parsed.maxPriceMinor) {
    parts.push(`under ₹${rupees(parsed.maxPriceMinor)}`);
  } else if (parsed.minPriceMinor) {
    parts.push(`above ₹${rupees(parsed.minPriceMinor)}`);
  }
  return parts;
}
