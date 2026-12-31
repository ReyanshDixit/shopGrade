import {
  FASHION_BRANCHES,
  fashionCategorySlugsForBranch,
  subcategoriesForBranch,
  type FashionBranch,
  type FashionSubcategory,
} from "@/lib/catalog/catalog";

export interface CatalogQueryIntent {
  /** True when the query explicitly references fashion or a branch/subcategory. */
  isFashion: boolean;
  /** Alias describing whether any category scope was inferred. */
  isScoped: boolean;
  root: boolean;
  /** Top-level aisle slug inferred from the query (for example `electronics`). */
  rootCategory: string | null;
  branches: FashionBranch[];
  subcategory: FashionSubcategory | null;
  /** Canonical category path, e.g. fashion/boys/outerwear or electronics. */
  categoryPath: string | null;
  /** Category slugs that satisfy the requested hierarchy. Empty = no category restriction. */
  categorySlugs: string[];
  /** Meaningful lexical search terms (hierarchy words/stopwords removed). */
  tokens: string[];
  searchText: string;
  ageYears: number | null;
  wantsWarm: boolean;
}

/** @deprecated use CatalogQueryIntent */
export type FashionQueryIntent = CatalogQueryIntent;

const BRANCH_PATTERNS: { branch: FashionBranch; pattern: RegExp }[] = [
  { branch: "women", pattern: /\b(women|women's|womens|woman|ladies|lady|female)\b/i },
  { branch: "men", pattern: /\b(men|men's|mens|man|male|gents?|gentlemen)\b/i },
  { branch: "girls", pattern: /\b(girls?|girl's|girls')\b/i },
  { branch: "boys", pattern: /\b(boys?|boy's|boys')\b/i },
];

const SUBCATEGORY_PATTERNS: { subcategory: FashionSubcategory; pattern: RegExp }[] = [
  {
    subcategory: "dresses",
    pattern: /\b(dress|dresses|gown|gowns|frock|frocks)\b/i,
  },
  {
    subcategory: "footwear",
    pattern:
      /\b(footwear|shoes?|sneakers?|trainers?|sandals?|boots?|loafers?|heels?|flats?|slides?|slippers?|moccasins?|espadrilles?)\b/i,
  },
  {
    subcategory: "accessories",
    pattern:
      /\b(accessor(?:y|ies)|watch(?:es)?|belts?|wallets?|caps?|sunglasses?|handbags?|bags?|earrings?|scar(?:f|ves)|backpacks?|headbands?|hair\s*clips?|jewel(?:le)?ry|necklaces?|pendants?|bracelets?)\b/i,
  },
  {
    subcategory: "outerwear",
    pattern:
      /\b(outerwear|jackets?|coats?|sweaters?|cardigans?|hoodies?|sweatshirts?|fleece|parka|puffer|blazer)\b/i,
  },
  {
    subcategory: "bottoms",
    pattern:
      /\b(bottoms?|jeans?|trousers?|pants?|chinos?|shorts?|skirts?|leggings?|joggers?|track\s*pants?)\b/i,
  },
  {
    subcategory: "tops",
    pattern:
      /\b(tops?|t[-\s]?shirts?|tshirts?|tees?|shirts?|polos?|blouses?)\b/i,
  },
];

interface RootCategoryPattern {
  category: string;
  label: string;
  /** Words that imply the aisle (including product nouns such as "headphones"). */
  pattern: RegExp;
  /** Generic aisle words removed from the lexical query; product nouns stay. */
  strip: RegExp;
}

/**
 * Broad catalog words and common product nouns that reliably map to one aisle.
 * These are checked before fashion subcategory words so "electronics
 * accessories" stays in Electronics.
 */
const ROOT_CATEGORY_PATTERNS: RootCategoryPattern[] = [
  {
    category: "electronics",
    label: "Electronics",
    pattern:
      /\b(electronics?|gadgets?|headphones?|headsets?|earphones?|earbuds?|airpods?|speakers?|soundbars?|keyboards?|mouse|mice|laptops?|macbooks?|computers?|monitors?|smartphones?|mobile\s+phones?|iphones?|tablets?|ipads?|chargers?|charging\s+cables?|power\s+banks?|cameras?|webcams?|printers?|routers?|smart\s*watch(?:es)?|smartwatches?|gaming|consoles?|tripods?|microphones?)\b/i,
    strip: /\b(electronics?|gadgets?|tech)\b/i,
  },
  {
    category: "furniture",
    label: "Furniture",
    pattern:
      /\b(furniture|sofas?|couches?|sectionals?|chairs?|stools?|ottomans?|benches?|tables?|desks?|beds?|mattresses?|nightstands?|dressers?|cabinets?|bookcases?|shelves|shelf)\b/i,
    strip: /\b(furniture)\b/i,
  },
  {
    category: "home-decor",
    label: "Home & Decor",
    pattern:
      /\b(home\s*(?:&|and)?\s*decor|decor|rugs?|carpets?|dhurries?|lamps?|lighting|chandeliers?|sconces?|wall\s+art|wall\s+decor|paintings?|posters?|mirrors?|vases?|curtains?|cushions?|throw\s+pillows?|candles?|clocks?)\b/i,
    strip: /\b(home\s*(?:&|and)?\s*decor|decor)\b/i,
  },
  {
    category: "home-kitchen",
    label: "Home & Kitchen",
    pattern:
      /\b(home\s*(?:&|and)?\s*kitchen|kitchenware|kitchen|cookware|pans?|pots?|skillets?|kettles?|utensils?|spatulas?|blenders?|toasters?|bakeware|cutlery|tableware|mugs?|tumblers?|flasks?|drinkware|coffee\s+makers?|storage\s+containers?)\b/i,
    strip: /\b(home\s*(?:&|and)?\s*kitchen|kitchenware|kitchen)\b/i,
  },
  {
    category: "grocery",
    label: "Grocery",
    pattern:
      /\b(grocer(?:y|ies)|pantry|snacks?|chocolate(?:s)?|cereal|rice|pasta|sauces?|cookies?|candy|spices?|honey|jam|coffee|tea)\b/i,
    strip: /\b(grocer(?:y|ies)|pantry|food)\b/i,
  },
  {
    category: "beauty-personal-care",
    label: "Beauty & Personal Care",
    pattern:
      /\b(beauty|personal\s*care|skincare|skin\s*care|moisturi[sz]ers?|face\s+wash|serums?|lotions?|sunscreen|cleansers?|makeup|lipsticks?|mascara|eyeshadow|cosmetics?|grooming|perfumes?|fragrances?|shampoo|haircare|hair\s+care|soaps?)\b/i,
    strip: /\b(beauty|personal\s*care)\b/i,
  },
  {
    category: "health-wellness",
    label: "Health & Wellness",
    pattern:
      /\b(health|wellness|vitamins?|supplements?|protein|probiotics?|minerals?|herbal|first\s+aid|thermometers?)\b/i,
    strip: /\b(health|wellness)\b/i,
  },
  {
    category: "sports-fitness",
    label: "Sports & Outdoors",
    pattern:
      /\b(sports?|fitness|outdoor|yoga|dumbbells?|gym|cycling|bikes?|camping|tents?|cricket|football|badminton|rackets?|workout)\b/i,
    strip: /\b(sports?|outdoor)\b/i,
  },
  {
    category: "pet-supplies",
    label: "Pet Supplies",
    pattern:
      /\b(pet\s*supplies|pet|pets|dog|dogs|puppy|cat|cats|kitten|litter|waste\s+bags?|pet\s+food)\b/i,
    strip: /\b(pet\s*supplies|pets?)\b/i,
  },
  {
    category: "books-stationery",
    label: "Books & Stationery",
    pattern:
      /\b(books?|stationery|pens?|pencils?|journals?|notebooks?|binders?|office\s+supplies|teaching\s+aids?|card\s+stock|sticky\s+notes?)\b/i,
    strip: /\b(books?|stationery)\b/i,
  },
  {
    category: "automotive",
    label: "Automotive",
    pattern:
      /\b(automotive|car|cars|motorcycle|motorcycles|vehicle|vehicles|tyres?|tires?|steering\s+covers?|car\s+accessories?)\b/i,
    strip: /\b(automotive)\b/i,
  },
  {
    category: "tools-hardware",
    label: "Tools & Hardware",
    pattern:
      /\b(tools?|hardware|drills?|hammers?|screwdrivers?|wrenches?|spanners?|pliers?|saws?|tool\s+kits?|safety\s+gear)\b/i,
    strip: /\b(tools?|hardware)\b/i,
  },
];

const FASHION_ROOT_PATTERN = /\b(fashion|apparel|clothing|clothes|outfits?|garments?)\b/i;

const BRANCH_TOKEN = /\b(women|women's|womens|woman|ladies|lady|female|men|men's|mens|man|male|gents?|gentlemen|girls?|girl's|girls'|boys?|boy's|boys'|kids?|children|child)\b/gi;

const STOPWORDS = new Set([
  "a", "an", "the", "for", "of", "to", "in", "on", "at", "by", "with", "from", "and", "or",
  "me", "my", "i", "we", "you", "your", "please", "show", "find", "give", "need", "want",
  "looking", "look", "some", "any", "something", "good", "nice", "best", "cheapest", "cheap",
  "rated", "rating", "reviews", "review", "price", "under", "over", "below", "above", "budget",
  "size", "fit", "wear", "wearing", "clothes", "clothing", "cloths", "apparel", "fashion",
  "outfit", "outfits", "product", "products", "item", "items", "buy", "purchase", "order",
  "recommend", "suggest", "suggestion", "options", "option", "list", "available",
  "year", "years", "yrs", "yr", "old", "aged", "age", "kids", "kid", "children", "child",
  "boy", "boys", "girl", "girls", "men", "mens", "women", "womens", "man", "woman",
  "accessories", "accessory", "gadgets", "gadget", "stuff", "things", "thing", "cheap",
  "affordable", "premium", "top", "new", "latest", "trending", "popular", "online", "india",
  "essentials", "gear", "foods", "food",
  // Common Hindi/Hinglish filler words so "mujhe headphones dikhao" ranks on
  // "headphones" instead of matching filler tokens.
  "kya", "aap", "tum", "mujhe", "humein", "hume", "dikha", "dikhao", "dikhaiye", "dhikhao",
  "batao", "bataiye", "sakte", "sakta", "sakti", "ho", "hai", "hain", "hoon", "ke", "ka",
  "ki", "ko", "se", "mein", "liye", "kuch", "chahiye", "wala", "wali", "wale", "achha",
  "accha", "achhe", "thoda", "zara", "please",
]);

/**
 * Understands hierarchical catalog queries across every aisle:
 *  - "fashion" -> entire fashion tree
 *  - "boys clothes" -> Boys (all Boys subcategories)
 *  - "girls dresses" -> Girls -> Dresses
 *  - "warm jacket for a 10-year-old boy" -> Boys -> Outerwear, lexical "warm jacket", age 10
 *  - "headphones" / "electronics" -> Electronics aisle
 *  - "blue" -> unscoped lexical search
 */
export function parseCatalogQuery(query: string): CatalogQueryIntent {
  const raw = query.trim();
  const lower = raw.toLowerCase();

  const explicitRoot = ROOT_CATEGORY_PATTERNS.find(({ pattern }) => pattern.test(lower)) ?? null;
  const fashionRootExplicit = FASHION_ROOT_PATTERN.test(lower);
  const branches = new Set<FashionBranch>();

  // "kids"/"children" always targets the Boys + Girls fashion branches.
  if (/\b(kids?|children|child)\b/i.test(lower)) {
    branches.add("boys");
    branches.add("girls");
  }
  // Only infer fashion branches when no different aisle was named explicitly.
  if (!explicitRoot || explicitRoot.category === "fashion") {
    for (const { branch, pattern } of BRANCH_PATTERNS) {
      if (pattern.test(lower)) branches.add(branch);
    }
  }

  let subcategory: FashionSubcategory | null = null;
  if (!explicitRoot) {
    for (const { subcategory: candidate, pattern } of SUBCATEGORY_PATTERNS) {
      if (pattern.test(lower)) {
        subcategory = candidate;
        break;
      }
    }
  }

  const ageMatch =
    /\b(\d{1,2})\s*(?:-\s*)?(?:year|yr)s?(?:[-\s]*old)?\b/i.exec(lower) ??
    /\b(?:age|aged)\s*(\d{1,2})\b/i.exec(lower);
  const ageYears = ageMatch ? Math.min(18, Math.max(1, Number(ageMatch[1]))) : null;

  const isFashion =
    !explicitRoot && (fashionRootExplicit || branches.size > 0 || subcategory !== null);
  const nonFashionRoot = explicitRoot?.category ?? null;
  const branchList = isFashion ? FASHION_BRANCHES.filter((branch) => branches.has(branch)) : [];
  const rootCategory = nonFashionRoot ?? (isFashion ? "fashion" : null);

  let categoryPath: string | null = null;
  if (isFashion) {
    if (branches.size === 1 && subcategory) {
      categoryPath = `fashion/${branchList[0]}/${subcategory}`;
    } else if (branches.size === 1) {
      categoryPath = `fashion/${branchList[0]}`;
    } else if (subcategory && !fashionRootExplicit) {
      categoryPath = `fashion/*/${subcategory}`;
    } else {
      categoryPath = "fashion";
    }
  } else if (nonFashionRoot) {
    categoryPath = nonFashionRoot;
  }

  const categorySlugs: string[] = [];
  if (isFashion) {
    const targetBranches = branchList.length > 0 ? branchList : [...FASHION_BRANCHES];
    if (subcategory) {
      for (const branch of targetBranches) {
        if ((subcategoriesForBranch(branch) as readonly string[]).includes(subcategory)) {
          categorySlugs.push(`${branch}-${subcategory}`);
        } else if (branchList.length > 0) {
          // Explicitly requesting a non-existent branch/subcategory (for example
          // "men dresses") must honestly return no products.
          categorySlugs.push(`__no_products__${branch}-${subcategory}`);
        }
      }
    } else if (branchList.length === 0) {
      // Whole fashion tree: root + branches + all real leaves.
      categorySlugs.push("fashion", ...FASHION_BRANCHES);
      for (const branch of FASHION_BRANCHES) {
        categorySlugs.push(...fashionCategorySlugsForBranch(branch));
      }
    } else {
      for (const branch of targetBranches) {
        categorySlugs.push(...fashionCategorySlugsForBranch(branch));
      }
    }
  } else if (nonFashionRoot) {
    categorySlugs.push(nonFashionRoot);
  }

  // Strip hierarchy / age / aisle words from the lexical query.
  let lexical = raw
    .replace(BRANCH_TOKEN, " ")
    .replace(/\b\d{1,2}\s*(?:-\s*)?(?:year|yr)s?(?:[-\s]*old)?\b/gi, " ")
    .replace(/\b(?:age|aged)\s*\d{1,2}\b/gi, " ");
  if (fashionRootExplicit) {
    lexical = lexical.replace(new RegExp(FASHION_ROOT_PATTERN.source, "gi"), " ");
  }
  if (explicitRoot) {
    lexical = lexical.replace(new RegExp(explicitRoot.strip.source, "gi"), " ");
  }
  const tokens = lexical
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^-+|-+$/g, ""))
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token) && !/^\d+$/.test(token));

  const wantsWarm = /\b(warm|winter|thermal|fleece|insulated|cold)\b/i.test(lower);

  return {
    isFashion,
    isScoped: categorySlugs.length > 0,
    root: fashionRootExplicit,
    rootCategory,
    branches: branchList,
    subcategory,
    categoryPath,
    categorySlugs: [...new Set(categorySlugs)],
    tokens: [...new Set(tokens)],
    searchText: [...new Set(tokens)].join(" "),
    ageYears,
    wantsWarm,
  };
}

/** Back-compat alias for callers and tests written for the fashion-only parser. */
export const parseFashionQuery = parseCatalogQuery;
