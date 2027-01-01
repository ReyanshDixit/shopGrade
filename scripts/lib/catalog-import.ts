import { readFileSync } from "node:fs";
import path from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  APPAREL_SIZES,
  categorySlugForProduct,
  demoImageAlt,
  demoImageId,
  demoSizeVariantId,
  demoVariantId,
  isApparelProduct,
  rootCategoryForProduct,
  simulateListing,
  simulatedSizeStock,
  validateDemoCatalog,
  type CatalogCategory,
  type CatalogFile,
  type CatalogProduct,
} from "../../src/lib/catalog/catalog";
import { cacheDeleteByPrefix } from "../../src/lib/cache";

export const CATALOG_DATASET_PATH = path.join(
  process.cwd(),
  "data/catalog/shopgrade-demo-catalog.json",
);

/** Product id prefixes used by ShopGrade catalog seeds over time. */
const CATALOG_PRODUCT_PREFIXES = ["sgf", "sgc", "sgprod"] as const;

export interface CatalogImportSummary {
  datasetProducts: number;
  categories: number;
  productsCreated: number;
  variantsCreated: number;
  imagesCreated: number;
  referencedKept: number;
  legacyArchived: number;
  legacyDeleted: number;
  legacyCategoriesDeleted: number;
  staleRemoved: number;
  staleArchived: number;
  cacheCleared: boolean;
}

export function loadCatalog(datasetPath = CATALOG_DATASET_PATH): CatalogFile {
  const raw = readFileSync(datasetPath, "utf8");
  const dataset = JSON.parse(raw) as CatalogFile;
  const errors = validateDemoCatalog(dataset);
  if (errors.length > 0) {
    throw new Error(`Invalid catalog dataset: ${errors.slice(0, 5).join("; ")}`);
  }
  return dataset;
}

export interface BuiltRows {
  products: Prisma.ProductCreateManyInput[];
  variants: Prisma.ProductVariantCreateManyInput[];
  images: Prisma.ProductImageCreateManyInput[];
}

function skuFor(product: Pick<CatalogProduct, "source" | "sourceId">): string {
  const prefix = product.source === "abo" ? "ABO" : "DUM";
  return `SG-${prefix}-${product.sourceId}`.toUpperCase().replace(/[^A-Z0-9-]/g, "-");
}

function categoryDisplayName(dataset: CatalogFile, product: CatalogProduct): string {
  const root = rootCategoryForProduct(product);
  return dataset.categories.find((category) => category.slug === root)?.name ?? root;
}

function productSpecs(dataset: CatalogFile, product: CatalogProduct, apparel: boolean): Prisma.InputJsonValue {
  const specs: Record<string, string> = {
    Brand: product.brand,
    Category: categoryDisplayName(dataset, product),
  };
  if (product.color) specs.Colour = product.color;
  if (product.category === "fashion") {
    const parts = product.categoryPath.split("/");
    if (parts[1]) specs.Department = parts[1].charAt(0).toUpperCase() + parts[1].slice(1);
  }
  if (apparel) {
    specs.Sizes = APPAREL_SIZES.join(", ");
  }
  return specs;
}

function mergedTags(product: CatalogProduct, listingTags: string[]): string[] {
  return [...new Set([...product.tags, ...listingTags])];
}

function toProductRow(
  dataset: CatalogFile,
  product: CatalogProduct,
  categoryId: string,
): Prisma.ProductCreateManyInput {
  const listing = simulateListing(product, product.sourceCategory);
  const apparel = isApparelProduct(product);
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    brand: product.brand,
    status: "ACTIVE",
    catalogSource: "DEMO",
    categoryId,
    sellerId: null,
    basePrice: (listing.priceMinor / 100).toFixed(2),
    currency: "INR",
    rating: listing.rating,
    reviewCount: listing.reviewCount,
    tags: mergedTags(product, listing.tags),
    specs: productSpecs(dataset, product, apparel),
    createdAt: listing.createdAt,
    updatedAt: listing.createdAt,
  };
}

function toVariantRows(product: CatalogProduct): Prisma.ProductVariantCreateManyInput[] {
  const listing = simulateListing(product, product.sourceCategory);
  const price = (listing.priceMinor / 100).toFixed(2);
  const compareAt = listing.compareAtPriceMinor ? (listing.compareAtPriceMinor / 100).toFixed(2) : null;
  const sku = skuFor(product);
  if (!isApparelProduct(product)) {
    return [
      {
        id: demoVariantId(product.id),
        productId: product.id,
        sku,
        name: "Default",
        attributes: {},
        price,
        compareAtPrice: compareAt,
        stock: listing.stock,
        reserved: 0,
        weightGrams: listing.weightGrams,
        isActive: true,
        createdAt: listing.createdAt,
        updatedAt: listing.createdAt,
      },
    ];
  }
  return APPAREL_SIZES.map((size) => ({
    id: demoSizeVariantId(product.id, size),
    productId: product.id,
    sku: `${sku}-${size}`,
    name: size,
    attributes: { Size: size, Fit: "Regular" },
    price,
    compareAtPrice: compareAt,
    stock: simulatedSizeStock(product, size, listing.stock),
    reserved: 0,
    weightGrams: listing.weightGrams,
    isActive: true,
    createdAt: listing.createdAt,
    updatedAt: listing.createdAt,
  }));
}

function toImageRows(product: CatalogProduct): Prisma.ProductImageCreateManyInput[] {
  const listing = simulateListing(product, product.sourceCategory);
  return [
    {
      id: demoImageId(product.id),
      productId: product.id,
      url: product.imageUrl,
      alt: demoImageAlt(product),
      status: "READY" as const,
      width: 0,
      height: 0,
      position: 0,
      createdAt: listing.createdAt,
      updatedAt: listing.createdAt,
    },
  ];
}

export function buildCatalogRows(
  dataset: CatalogFile,
  categoryIds: Map<string, string>,
): BuiltRows {
  const products: Prisma.ProductCreateManyInput[] = [];
  const variants: Prisma.ProductVariantCreateManyInput[] = [];
  const images: Prisma.ProductImageCreateManyInput[] = [];

  for (const product of dataset.products) {
    const categorySlug = categorySlugForProduct(product);
    const categoryId = categoryIds.get(categorySlug);
    if (!categoryId) throw new Error(`Missing category id for ${categorySlug}`);
    products.push(toProductRow(dataset, product, categoryId));
    variants.push(...toVariantRows(product));
    images.push(...toImageRows(product));
  }
  return { products, variants, images };
}

function chunks<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    result.push(values.slice(index, index + size));
  }
  return result;
}

async function upsertCategoryTree(
  prisma: PrismaClient,
  categories: CatalogCategory[],
): Promise<Map<string, string>> {
  const bySlug = new Map(categories.map((category) => [category.slug, category]));
  const categoryIds = new Map<string, string>();

  const ensure = async (category: CatalogCategory): Promise<string> => {
    const existing = categoryIds.get(category.slug);
    if (existing) return existing;
    let parentId: string | null = null;
    if (category.parent) {
      const parent = bySlug.get(category.parent);
      if (!parent) throw new Error(`Unknown parent category ${category.parent}`);
      parentId = await ensure(parent);
    }
    const row = await prisma.category.upsert({
      where: { slug: category.slug },
      update: { name: category.name, description: category.description, parentId },
      create: {
        name: category.name,
        slug: category.slug,
        description: category.description,
        parentId,
      },
    });
    categoryIds.set(category.slug, row.id);
    return row.id;
  };

  for (const category of categories) await ensure(category);
  return categoryIds;
}

async function upsertReferencedProduct(
  prisma: PrismaClient,
  dataset: CatalogFile,
  product: CatalogProduct,
  categoryId: string,
): Promise<void> {
  const listing = simulateListing(product, product.sourceCategory);
  const price = (listing.priceMinor / 100).toFixed(2);
  const compareAt = listing.compareAtPriceMinor ? (listing.compareAtPriceMinor / 100).toFixed(2) : null;
  const apparel = isApparelProduct(product);

  await prisma.product.update({
    where: { id: product.id },
    data: {
      name: product.name,
      slug: product.slug,
      description: product.description,
      brand: product.brand,
      status: "ACTIVE",
      catalogSource: "DEMO",
      categoryId,
      basePrice: price,
      currency: "INR",
      rating: listing.rating,
      reviewCount: listing.reviewCount,
      tags: mergedTags(product, listing.tags),
      specs: productSpecs(dataset, product, apparel),
    },
  });

  const desired = toVariantRows(product).map((variant) => ({
    ...variant,
    attributes: variant.attributes as Prisma.InputJsonValue,
  }));
  const desiredIds = new Set(desired.map((variant) => String(variant.id)));
  const existingVariants = await prisma.productVariant.findMany({
    where: { productId: product.id },
    select: { id: true },
  });
  const staleIds = existingVariants.map((variant) => variant.id).filter((id) => !desiredIds.has(id));
  if (staleIds.length > 0) {
    await prisma.productVariant.updateMany({
      where: { id: { in: staleIds } },
      data: { isActive: false },
    });
  }
  for (const variant of desired) {
    await prisma.productVariant.upsert({
      where: { id: String(variant.id) },
      update: {
        sku: variant.sku,
        name: variant.name,
        attributes: variant.attributes as Prisma.InputJsonValue,
        price: variant.price,
        compareAtPrice: variant.compareAtPrice ?? null,
        stock: variant.stock,
        weightGrams: variant.weightGrams,
        isActive: true,
      },
      create: {
        id: String(variant.id),
        productId: product.id,
        sku: variant.sku,
        name: variant.name,
        attributes: variant.attributes as Prisma.InputJsonValue,
        price: variant.price,
        compareAtPrice: variant.compareAtPrice ?? null,
        stock: variant.stock,
        reserved: 0,
        weightGrams: variant.weightGrams,
        isActive: true,
      },
    });
  }
  for (const image of toImageRows(product)) {
    await prisma.productImage.upsert({
      where: { id: String(image.id) },
      update: { url: image.url, alt: image.alt, status: "READY", position: image.position },
      create: {
        id: String(image.id),
        productId: product.id,
        url: image.url,
        alt: image.alt,
        status: "READY",
        width: image.width ?? 0,
        height: image.height ?? 0,
        position: image.position,
      },
    });
  }
  void compareAt;
}

export interface ImportCatalogOptions {
  datasetPath?: string;
  /** When true (default) catalog products are refreshed; order-referenced rows update in place. */
  refresh?: boolean;
  /** Remove or archive superseded catalog rows and empty legacy categories. */
  cleanupLegacy?: boolean;
  /** Skip the Redis cache purge (useful for unit tests). */
  skipCachePurge?: boolean;
}

export async function archiveRetiredCatalogProducts(prisma: PrismaClient, dataset: CatalogFile): Promise<number> {
  const ids = (dataset.retiredProducts ?? []).map((row) => row.product.id);
  if (ids.length === 0) return 0;
  const archived = await prisma.product.updateMany({
    where: { id: { in: ids }, catalogSource: "DEMO", status: { not: "ARCHIVED" } },
    data: { status: "ARCHIVED" },
  });
  return archived.count;
}

export async function importCatalog(
  prisma: PrismaClient,
  options: ImportCatalogOptions = {},
): Promise<CatalogImportSummary> {
  const dataset = loadCatalog(options.datasetPath);
  const refresh = options.refresh ?? true;
  const cleanupLegacy = options.cleanupLegacy ?? true;

  const categoryIds = await upsertCategoryTree(prisma, dataset.categories);

  const datasetIds = dataset.products.map((product) => product.id);
  const knownIds = [...datasetIds, ...(dataset.retiredProducts ?? []).map((row) => row.product.id)];
  const retiredArchived = await archiveRetiredCatalogProducts(prisma, dataset);
  const stalePrefixFilter = CATALOG_PRODUCT_PREFIXES.map((prefix) => ({ id: { startsWith: prefix } }));

  // Catalog rows that are no longer in the committed dataset.
  const staleRows = await prisma.product.findMany({
    where: { NOT: { id: { in: knownIds } }, OR: stalePrefixFilter },
    select: { id: true },
  });
  const allStaleIds = staleRows.map((row) => row.id);
  let staleRemoved = 0;
  let staleArchived = retiredArchived;
  if (cleanupLegacy && allStaleIds.length > 0) {
    const staleReferenced = await prisma.orderItem.findMany({
      where: { productId: { in: allStaleIds } },
      select: { productId: true },
      distinct: ["productId"],
    });
    const referencedIds = staleReferenced.map((row) => row.productId);
    const archiveCategoryId = categoryIds.get("fashion") ?? [...categoryIds.values()][0];
    if (referencedIds.length > 0 && archiveCategoryId) {
      const archived = await prisma.product.updateMany({
        where: { id: { in: referencedIds }, status: { not: "ARCHIVED" } },
        data: { status: "ARCHIVED", categoryId: archiveCategoryId },
      });
      staleArchived += archived.count;
      await prisma.cartItem.deleteMany({ where: { productId: { in: referencedIds } } });
    }
    const removed = await prisma.product.deleteMany({
      where: { id: { in: allStaleIds, notIn: referencedIds } },
    });
    staleRemoved = removed.count;
  }

  const referencedRows = await prisma.orderItem.findMany({
    where: { productId: { in: datasetIds } },
    select: { productId: true },
    distinct: ["productId"],
  });
  const referencedIds = new Set(referencedRows.map((row) => row.productId));
  const referencedProducts = dataset.products.filter((product) => referencedIds.has(product.id));
  const replaceableIds = refresh
    ? datasetIds.filter((id) => !referencedIds.has(id))
    : datasetIds;

  const existingRows = refresh
    ? []
    : await prisma.product.findMany({
        where: { id: { in: datasetIds } },
        select: { id: true },
      });
  const existingIds = new Set(existingRows.map((row) => row.id));

  if (replaceableIds.length > 0) {
    await prisma.product.deleteMany({ where: { id: { in: replaceableIds } } });
  }

  const toCreate = dataset.products.filter(
    (product) => !referencedIds.has(product.id) && !existingIds.has(product.id),
  );
  const { products, variants, images } = buildCatalogRows(
    { ...dataset, products: toCreate },
    categoryIds,
  );

  for (const batch of chunks(products, 300)) {
    await prisma.product.createMany({ data: batch, skipDuplicates: true });
  }
  for (const batch of chunks(variants, 400)) {
    await prisma.productVariant.createMany({ data: batch, skipDuplicates: true });
  }
  for (const batch of chunks(images, 400)) {
    await prisma.productImage.createMany({ data: batch, skipDuplicates: true });
  }

  for (const product of referencedProducts) {
    const categoryId = categoryIds.get(categorySlugForProduct(product));
    if (!categoryId) throw new Error(`Missing category id for ${categorySlugForProduct(product)}`);
    await upsertReferencedProduct(prisma, dataset, product, categoryId);
  }

  // Remove superseded categories that no longer hold any product.
  let legacyCategoriesDeleted = 0;
  if (cleanupLegacy) {
    const datasetCategoryIds = new Set(categoryIds.values());
    const pruned = await prisma.category.deleteMany({
      where: { id: { notIn: [...datasetCategoryIds] }, products: { none: {} } },
    });
    legacyCategoriesDeleted = pruned.count;
  }

  let cacheCleared = false;
  if (!options.skipCachePurge) {
    try {
      for (const prefix of ["product:", "products:", "search:", "facets:", "home:", "categories:", "agent:"]) {
        await cacheDeleteByPrefix(prefix);
      }
      cacheCleared = true;
    } catch {
      cacheCleared = false;
    }
  }

  return {
    datasetProducts: dataset.products.length,
    categories: dataset.categories.length,
    productsCreated: products.length,
    variantsCreated: variants.length,
    imagesCreated: images.length,
    referencedKept: referencedProducts.length,
    legacyArchived: staleArchived,
    legacyDeleted: staleRemoved,
    legacyCategoriesDeleted,
    staleRemoved,
    staleArchived,
    cacheCleared,
  };
}

/** Back-compat aliases for scripts and tests written for the fashion-only catalog. */
export const importFashionCatalog = importCatalog;
export const loadFashionCatalog = loadCatalog;
export const FASHION_CATALOG_PATH = CATALOG_DATASET_PATH;
export const importDemoCatalog = importCatalog;
export const loadDemoCatalog = loadCatalog;
