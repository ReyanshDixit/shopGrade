import { z } from "zod";

/**
 * Curated ShopGrade fashion catalog.
 *
 * One clean, normalized fashion catalog replaces the earlier mixed dataset:
 * 2,400 products across Men, Women, Boys and Girls and their subcategories
 * (tops, bottoms, dresses, outerwear, footwear, accessories).
 */

export const FASHION_BRANCHES = ["men", "women", "boys", "girls"] as const;
export type FashionBranch = (typeof FASHION_BRANCHES)[number];

export const FASHION_SUBCATEGORIES = [
  "tops",
  "bottoms",
  "dresses",
  "outerwear",
  "footwear",
  "accessories",
] as const;
export type FashionSubcategory = (typeof FASHION_SUBCATEGORIES)[number];

/** Dresses are only present in the Women and Girls branches. */
export function subcategoriesForBranch(branch: FashionBranch): readonly FashionSubcategory[] {
  return branch === "men" || branch === "boys"
    ? FASHION_SUBCATEGORIES.filter((subcategory) => subcategory !== "dresses")
    : FASHION_SUBCATEGORIES;
}

export function fashionCategorySlugsForBranch(branch: FashionBranch): string[] {
  return [branch, ...subcategoriesForBranch(branch).map((sub) => `${branch}-${sub}`)];
}

export interface FashionCatalogCategory {
  slug: string;
  name: string;
  parent: string | null;
  description: string;
}

export interface FashionCatalogVariant {
  size: string;
  sku: string;
  stock: number;
  priceMinor: number;
  compareAtPriceMinor: number | null;
}

export interface FashionCatalogProduct {
  id: string;
  name: string;
  slug: string;
  brand: string;
  categorySlug: string;
  categoryPath: string;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  currency: string;
  images: string[];
  description: string;
  stock: number;
  rating: string;
  reviewCount: number;
  tags: string[];
  attributes: Record<string, string>;
  variants: FashionCatalogVariant[];
}

export interface FashionCatalogFile {
  schemaVersion: number;
  generatedAt: string;
  title: string;
  description: string;
  categories: FashionCatalogCategory[];
  products: FashionCatalogProduct[];
}

const categorySchema = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  parent: z.string().min(1).nullable(),
  description: z.string().min(1),
});

const variantSchema = z.object({
  size: z.string().min(1),
  sku: z.string().min(3),
  stock: z.number().int().min(0),
  priceMinor: z.number().int().positive(),
  compareAtPriceMinor: z.number().int().positive().nullable(),
});

const productSchema = z.object({
  id: z.string().min(3),
  name: z.string().min(3),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  brand: z.string().min(1),
  categorySlug: z.string().min(1),
  categoryPath: z.string().min(1),
  priceMinor: z.number().int().positive(),
  compareAtPriceMinor: z.number().int().positive().nullable(),
  currency: z.string().length(3),
  images: z.array(z.string().min(1)).min(1),
  description: z.string().min(20),
  stock: z.number().int().min(0),
  rating: z.string(),
  reviewCount: z.number().int().min(0),
  tags: z.array(z.string()),
  attributes: z.record(z.string()),
  variants: z.array(variantSchema).min(1),
});

const catalogSchema = z.object({
  schemaVersion: z.literal(2),
  generatedAt: z.string(),
  title: z.string().min(1),
  description: z.string().min(1),
  categories: z.array(categorySchema).min(5),
  products: z.array(productSchema),
});

/** Returns human-readable validation errors; an empty array means valid. */
export function validateFashionCatalog(input: unknown): string[] {
  const parsed = catalogSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  }
  const catalog = parsed.data;
  const errors: string[] = [];
  if (catalog.products.length < 7000 || catalog.products.length > 8000) {
    errors.push(`catalog must contain 7000-8000 products (found ${catalog.products.length})`);
  }
  const categorySlugs = new Set<string>();
  for (const category of catalog.categories) {
    if (categorySlugs.has(category.slug)) errors.push(`duplicate category slug: ${category.slug}`);
    categorySlugs.add(category.slug);
  }
  if (!categorySlugs.has("fashion")) errors.push("missing root category: fashion");
  for (const branch of FASHION_BRANCHES) {
    const parent = catalog.categories.find((category) => category.slug === branch)?.parent;
    if (parent !== "fashion") errors.push(`branch ${branch} must have parent fashion`);
  }
  for (const category of catalog.categories) {
    if (category.parent && !categorySlugs.has(category.parent)) {
      errors.push(`category ${category.slug} has unknown parent ${category.parent}`);
    }
  }
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const coveredPaths = new Set<string>();
  for (const product of catalog.products) {
    if (ids.has(product.id)) errors.push(`duplicate product id: ${product.id}`);
    ids.add(product.id);
    if (slugs.has(product.slug)) errors.push(`duplicate slug: ${product.slug}`);
    slugs.add(product.slug);
    if (!categorySlugs.has(product.categorySlug)) {
      errors.push(`product ${product.id} references unknown category ${product.categorySlug}`);
    }
    const segments = product.categoryPath.split("/");
    const [root, branch, leaf] = segments;
    if (root === "fashion") {
      if (!FASHION_BRANCHES.includes(branch as FashionBranch) || !leaf) {
        errors.push(`product ${product.id} has invalid categoryPath ${product.categoryPath}`);
      } else {
        const allowed = subcategoriesForBranch(branch as FashionBranch) as readonly string[];
        if (!allowed.includes(leaf)) {
          errors.push(`product ${product.id} has invalid categoryPath ${product.categoryPath}`);
        } else {
          coveredPaths.add(`${branch}/${leaf}`);
        }
        if (product.categorySlug !== `${branch}-${leaf}`) {
          errors.push(`product ${product.id} categorySlug does not match categoryPath ${product.categoryPath}`);
        }
      }
    } else if (!categorySlugs.has(root) || segments.length < 2 || segments.length > 3) {
      errors.push(`product ${product.id} has invalid categoryPath ${product.categoryPath}`);
    } else if (product.categorySlug !== segments.join("-")) {
      errors.push(`product ${product.id} categorySlug does not match categoryPath ${product.categoryPath}`);
    }
    if (product.stock !== product.variants.reduce((sum, variant) => sum + variant.stock, 0)) {
      errors.push(`product ${product.id} stock does not match variant stock total`);
    }
    if (product.variants.some((variant) => variant.priceMinor < product.priceMinor)) {
      errors.push(`product ${product.id} variant price below base price`);
    }
  }
  for (const branch of FASHION_BRANCHES) {
    for (const leaf of subcategoriesForBranch(branch)) {
      if (!coveredPaths.has(`${branch}/${leaf}`)) {
        errors.push(`catalog is missing ${branch}/${leaf} products`);
      }
    }
  }
  return errors;
}

export function isFashionBranch(value: string): value is FashionBranch {
  return (FASHION_BRANCHES as readonly string[]).includes(value);
}
