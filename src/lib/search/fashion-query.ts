import {
  FASHION_BRANCHES,
  fashionCategorySlugsForBranch,
  subcategoriesForBranch,
  type FashionBranch,
  type FashionSubcategory,
} from "@/lib/catalog/fashion-catalog";

export interface FashionQueryIntent {
  /** True when the query explicitly references fashion or a branch/subcategory. */
  isFashion: boolean;
  root: boolean;
  branches: FashionBranch[];
  subcategory: FashionSubcategory | null;
  /** Canonical category path, e.g. fashion/boys/outerwear. */
  categoryPath: string | null;
  /** Category slugs that satisfy the requested hierarchy. Empty = no category restriction. */
  categorySlugs: string[];
  /** Meaningful lexical search terms (hierarchy words/stopwords removed). */
  tokens: string[];
  searchText: string;
  ageYears: number | null;
  wantsWarm: boolean;
}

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
      /\b(footwear|shoes?|sneakers?|trainers?|sandals?|boots?|loafers?|heels?|flats?|slides?|slippers?)\b/i,
  },
  {
    subcategory: "accessories",
    pattern:
      /\b(accessor(?:y|ies)|watch(?:es)?|belts?|wallets?|caps?|sunglasses?|handbags?|bags?|earrings?|scar(?:f|ves)|backpacks?|headbands?|hair\s*clips?)\b/i,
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

const BRANCH_TOKEN = /\b(women|women's|womens|woman|ladies|lady|female|men|men's|mens|man|male|gents?|gentlemen|girls?|girl's|girls'|boys?|boy's|boys'|kids?|children|child)\b/gi;

const STOPWORDS = new Set([
  "a", "an", "the", "for", "of", "to", "in", "on", "at", "by", "with", "from", "and", "or",
  "me", "my", "i", "we", "you", "your", "please", "show", "find", "give", "need", "want",
  "looking", "look", "some", "any", "something", "good", "nice", "best", "cheapest", "cheap",
  "rated", "rating", "reviews", "review", "price", "under", "over", "below", "above", "budget",
  "size", "fit", "wear", "wearing", "clothes", "clothing", "cloths", "apparel", "fashion",
  "outfit", "outfits", "product", "products", "item", "items", "buy", "purchase", "order",
  "show", "recommend", "suggest", "suggestion", "options", "option", "list", "available",
  "year", "years", "yrs", "yr", "old", "aged", "age", "kids", "kid", "children", "child",
  "boy", "boys", "girl", "girls", "men", "mens", "women", "womens", "man", "woman",
]);

/**
 * Understands hierarchical fashion queries:
 *  - "fashion" -> entire fashion tree
 *  - "boys clothes" -> Boys (all Boys subcategories)
 *  - "girls dresses" -> Girls -> Dresses
 *  - "warm jacket for a 10-year-old boy" -> Boys -> Outerwear, lexical "warm jacket", age 10
 */
export function parseFashionQuery(query: string): FashionQueryIntent {
  const raw = query.trim();
  const lower = raw.toLowerCase();
  const branches = new Set<FashionBranch>();

  if (/\b(kids?|children|child)\b/i.test(lower)) {
    branches.add("boys");
    branches.add("girls");
  }
  for (const { branch, pattern } of BRANCH_PATTERNS) {
    if (pattern.test(lower)) branches.add(branch);
  }

  let subcategory: FashionSubcategory | null = null;
  for (const { subcategory: candidate, pattern } of SUBCATEGORY_PATTERNS) {
    if (pattern.test(lower)) {
      subcategory = candidate;
      break;
    }
  }

  const ageMatch =
    /\b(\d{1,2})\s*(?:-\s*)?(?:year|yr)s?(?:[-\s]*old)?\b/i.exec(lower) ??
    /\b(?:age|aged)\s*(\d{1,2})\b/i.exec(lower);
  const ageYears = ageMatch ? Math.min(18, Math.max(1, Number(ageMatch[1]))) : null;

  const rootExplicit = /\bfashion\b/i.test(lower);
  const isFashion = rootExplicit || branches.size > 0 || subcategory !== null;
  const branchList = FASHION_BRANCHES.filter((branch) => branches.has(branch));

  let categoryPath: string | null = null;
  if (branches.size === 1 && subcategory) {
    categoryPath = `fashion/${branchList[0]}/${subcategory}`;
  } else if (branches.size === 1) {
    categoryPath = `fashion/${branchList[0]}`;
  } else if (subcategory && !rootExplicit) {
    categoryPath = `fashion/*/${subcategory}`;
  } else if (isFashion) {
    categoryPath = "fashion";
  }

  const categorySlugs: string[] = [];
  if (isFashion) {
    const targetBranches = branchList.length > 0 ? branchList : [...FASHION_BRANCHES];
    if (subcategory) {
      for (const branch of targetBranches) {
        // Dresses exist only in Women and Girls; Men/Boys dress requests keep
        // the non-existent slug so they honestly return no products.
        if ((subcategoriesForBranch(branch) as readonly string[]).includes(subcategory)) {
          categorySlugs.push(`${branch}-${subcategory}`);
        } else {
          categorySlugs.push(`__no_products__${branch}-${subcategory}`);
        }
      }
    } else if (branches.size === 0) {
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
  }

  // Strip hierarchy / age words from the lexical query.
  let lexical = raw
    .replace(BRANCH_TOKEN, " ")
    .replace(/\b\d{1,2}\s*(?:-\s*)?(?:year|yr)s?(?:[-\s]*old)?\b/gi, " ")
    .replace(/\b(?:age|aged)\s*\d{1,2}\b/gi, " ");
  if (rootExplicit) lexical = lexical.replace(/\bfashion\b/gi, " ");
  const tokens = lexical
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^-+|-+$/g, ""))
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token) && !/^\d+$/.test(token));

  const wantsWarm = /\b(warm|winter|thermal|fleece|insulated|cold)\b/i.test(lower);

  return {
    isFashion,
    root: rootExplicit,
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
