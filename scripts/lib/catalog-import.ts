import { readFileSync } from "node:fs";
import path from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  APPAREL_SIZES,
  demoImageAlt,
  demoImageId,
  demoSizeVariantId,
  demoVariantId,
  isApparelProduct,
  listingSourceLabel,
  simulatedSizeStock,
  simulateListing,
  validateDemoCatalog,
  type DemoCatalogFile,
  type DemoCatalogProduct,
} from "../../src/lib/catalog/demo-catalog";
import { cacheDeleteByPrefix } from "../../src/lib/cache";

export const CATALOG_DATASET_PATH = path.join(
  process.cwd(),
  "data/catalog/shopgrade-demo-catalog.json",
);

const LEGACY_PRODUCT_PREFIX = "sgprod";
const LEGACY_CATEGORY_PREFIX = "sgcat";
const LEGACY_CATEGORY_SLUGS_TO_PRUNE = [
  "mobiles-accessories",
  "computers-laptops",
  "footwear",
  "toys-games",
  "baby-care",
] as const;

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

export function loadDemoCatalog(datasetPath = CATALOG_DATASET_PATH): DemoCatalogFile {
  const raw = readFileSync(datasetPath, "utf8");
  const dataset = JSON.parse(raw) as DemoCatalogFile;
  const errors = validateDemoCatalog(dataset);
  if (errors.length > 0) {
    throw new Error(`Invalid demo catalog dataset: ${errors.slice(0, 5).join("; ")}`);
  }
  return dataset;
}

interface BuiltRows {
  products: Prisma.ProductCreateManyInput[];
  variants: Prisma.ProductVariantCreateManyInput[];
  images: Prisma.ProductImageCreateManyInput[];
}

export function buildCatalogRows(
  dataset: DemoCatalogFile,
  categoryIds: Map<string, string>,
): BuiltRows {
  const categoryNames = new Map(dataset.categories.map((category) => [category.slug, category.name]));
  const products: Prisma.ProductCreateManyInput[] = [];
  const variants: Prisma.ProductVariantCreateManyInput[] = [];
  const images: Prisma.ProductImageCreateManyInput[] = [];

  for (const product of dataset.products) {
    const categoryId = categoryIds.get(product.category);
    if (!categoryId) throw new Error(`Missing category id for ${product.category}`);
    const listing = simulateListing(product, product.sourceCategory);
    const specs: Record<string, string> = {
      Brand: product.brand,
      Category: categoryNames.get(product.category) ?? product.category,
      "Data source": listingSourceLabel(product.source),
      "Source ID": product.sourceId,
    };
    if (product.color) specs.Colour = product.color;
    const apparel = isApparelProduct(product);
    if (apparel) {
      specs.Sizes = APPAREL_SIZES.join(", ");
      specs.Fit = "Regular (simulated size variants)";
    }
    const price = (listing.priceMinor / 100).toFixed(2);
    const compareAt = listing.compareAtPriceMinor
      ? (listing.compareAtPriceMinor / 100).toFixed(2)
      : null;
    const sku = `SG-${product.source === "abo" ? "ABO" : "DUM"}-${product.sourceId}`.toUpperCase();

    products.push({
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      brand: product.brand,
      status: "ACTIVE",
      catalogSource: "DEMO",
      categoryId,
      sellerId: null,
      basePrice: price,
      currency: "INR",
      rating: listing.rating,
      reviewCount: listing.reviewCount,
      tags: listing.tags,
      specs,
      createdAt: listing.createdAt,
      updatedAt: listing.createdAt,
    });

    if (apparel) {
      for (const size of APPAREL_SIZES) {
        variants.push({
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
        });
      }
    } else {
      variants.push({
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
      });
    }

    images.push({
      id: demoImageId(product.id),
      productId: product.id,
      url: product.imageUrl,
      alt: demoImageAlt(product),
      status: "READY",
      width: 0,
      height: 0,
      position: 0,
      createdAt: listing.createdAt,
      updatedAt: listing.createdAt,
    });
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

async function upsertReferencedProduct(
  prisma: PrismaClient,
  product: DemoCatalogProduct,
  categoryId: string,
): Promise<void> {
  const listing = simulateListing(product, product.sourceCategory);
  const price = (listing.priceMinor / 100).toFixed(2);
  const compareAt = listing.compareAtPriceMinor
    ? (listing.compareAtPriceMinor / 100).toFixed(2)
    : null;
  const sku = `SG-${product.source === "abo" ? "ABO" : "DUM"}-${product.sourceId}`.toUpperCase();
  const apparel = isApparelProduct(product);
  const specs: Prisma.InputJsonValue = {
    Brand: product.brand,
    "Data source": listingSourceLabel(product.source),
    "Source ID": product.sourceId,
    ...(product.color ? { Colour: product.color } : {}),
    ...(apparel
      ? { Sizes: APPAREL_SIZES.join(", "), Fit: "Regular (simulated size variants)" }
      : {}),
  };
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
      tags: listing.tags,
      specs,
    },
  });
  if (apparel) {
    // Keep any legacy default variant row for order history, but deactivate it
    // so shoppers can only buy the new size variants.
    await prisma.productVariant.updateMany({
      where: { id: demoVariantId(product.id) },
      data: { isActive: false },
    });
    for (const size of APPAREL_SIZES) {
      const sizeStock = simulatedSizeStock(product, size, listing.stock);
      await prisma.productVariant.upsert({
        where: { id: demoSizeVariantId(product.id, size) },
        update: {
          sku: `${sku}-${size}`,
          name: size,
          attributes: { Size: size, Fit: "Regular" },
          price,
          compareAtPrice: compareAt,
          stock: sizeStock,
          weightGrams: listing.weightGrams,
          isActive: true,
        },
        create: {
          id: demoSizeVariantId(product.id, size),
          productId: product.id,
          sku: `${sku}-${size}`,
          name: size,
          attributes: { Size: size, Fit: "Regular" },
          price,
          compareAtPrice: compareAt,
          stock: sizeStock,
          reserved: 0,
          weightGrams: listing.weightGrams,
          isActive: true,
        },
      });
    }
  } else {
    await prisma.productVariant.upsert({
      where: { id: demoVariantId(product.id) },
      update: {
        sku,
        name: "Default",
        price,
        compareAtPrice: compareAt,
        stock: listing.stock,
        weightGrams: listing.weightGrams,
        isActive: true,
      },
      create: {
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
      },
    });
  }
  await prisma.productImage.upsert({
    where: { id: demoImageId(product.id) },
    update: { url: product.imageUrl, alt: demoImageAlt(product), status: "READY", position: 0 },
    create: {
      id: demoImageId(product.id),
      productId: product.id,
      url: product.imageUrl,
      alt: demoImageAlt(product),
      status: "READY",
      position: 0,
    },
  });
}

export interface ImportCatalogOptions {
  datasetPath?: string;
  /** When true (default) dataset products are refreshed; order-referenced rows are updated in place. */
  refresh?: boolean;
  /** Remove or archive legacy synthetic `sgprod*` rows left by older seeds. */
  cleanupLegacy?: boolean;
  /** Skip the Redis cache purge (useful for unit tests). */
  skipCachePurge?: boolean;
}

export async function importDemoCatalog(
  prisma: PrismaClient,
  options: ImportCatalogOptions = {},
): Promise<CatalogImportSummary> {
  const dataset = loadDemoCatalog(options.datasetPath);
  const refresh = options.refresh ?? true;
  const cleanupLegacy = options.cleanupLegacy ?? true;

  const categoryIds = new Map<string, string>();
  for (const category of dataset.categories) {
    const row = await prisma.category.upsert({
      where: { slug: category.slug },
      update: { name: category.name, description: category.description },
      create: { name: category.name, slug: category.slug, description: category.description },
    });
    categoryIds.set(category.slug, row.id);
  }

  const datasetIds = dataset.products.map((product) => product.id);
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

  // Existing rows that will not be replaced (refresh=false) are skipped below.
  const existingRows = refresh
    ? []
    : await prisma.product.findMany({
        where: { id: { in: datasetIds } },
        select: { id: true },
      });
  const existingIds = new Set(existingRows.map((row) => row.id));

  if (replaceableIds.length > 0) {
    await prisma.product.deleteMany({
      where: { id: { in: replaceableIds } },
    });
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
    const categoryId = categoryIds.get(product.category);
    if (!categoryId) throw new Error(`Missing category id for ${product.category}`);
    await upsertReferencedProduct(prisma, product, categoryId);
  }

  let legacyArchived = 0;
  let legacyDeleted = 0;
  let legacyCategoriesDeleted = 0;
  let staleRemoved = 0;
  let staleArchived = 0;
  if (cleanupLegacy) {
    // Dataset rows that were removed from the committed dataset should not
    // linger in the storefront. Keep order-referenced ones as archived history.
    const datasetIdSet = new Set(datasetIds);
    const staleRows = await prisma.product.findMany({
      where: { id: { startsWith: "sgc" } },
      select: { id: true },
    });
    const staleIds = staleRows.map((row) => row.id).filter((id) => !datasetIdSet.has(id));
    if (staleIds.length > 0) {
      const staleReferencedRows = await prisma.orderItem.findMany({
        where: { productId: { in: staleIds } },
        select: { productId: true },
        distinct: ["productId"],
      });
      const staleReferencedIds = staleReferencedRows.map((row) => row.productId);
      if (staleReferencedIds.length > 0) {
        const archived = await prisma.product.updateMany({
          where: { id: { in: staleReferencedIds }, status: { not: "ARCHIVED" } },
          data: { status: "ARCHIVED" },
        });
        staleArchived = archived.count;
        await prisma.cartItem.deleteMany({ where: { productId: { in: staleReferencedIds } } });
      }
      const removed = await prisma.product.deleteMany({
        where: { id: { in: staleIds, notIn: staleReferencedIds } },
      });
      staleRemoved = removed.count;
    }

    const legacyReferencedRows = await prisma.orderItem.findMany({
      where: { productId: { startsWith: LEGACY_PRODUCT_PREFIX } },
      select: { productId: true },
      distinct: ["productId"],
    });
    const legacyReferencedIds = legacyReferencedRows.map((row) => row.productId);
    if (legacyReferencedIds.length > 0) {
      // Archived legacy rows stay so past order history remains intact, but
      // they are removed from active carts and cannot be purchased again.
      const archived = await prisma.product.updateMany({
        where: { id: { in: legacyReferencedIds }, status: { not: "ARCHIVED" } },
        data: { status: "ARCHIVED" },
      });
      legacyArchived = archived.count;
      await prisma.cartItem.deleteMany({
        where: { productId: { in: legacyReferencedIds } },
      });
    }
    const deleted = await prisma.product.deleteMany({
      where: {
        id: { startsWith: LEGACY_PRODUCT_PREFIX, notIn: legacyReferencedIds },
      },
    });
    legacyDeleted = deleted.count;

    const pruned = await prisma.category.deleteMany({
      where: {
        id: { startsWith: LEGACY_CATEGORY_PREFIX },
        slug: { notIn: dataset.categories.map((category) => category.slug), in: [...LEGACY_CATEGORY_SLUGS_TO_PRUNE] },
        products: { none: {} },
      },
    });
    legacyCategoriesDeleted = pruned.count;
  }

  let cacheCleared = false;
  if (!options.skipCachePurge) {
    try {
      for (const prefix of ["product:", "products:", "facets:", "home:", "categories:"]) {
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
    legacyArchived,
    legacyDeleted,
    legacyCategoriesDeleted,
    staleRemoved,
    staleArchived,
    cacheCleared,
  };
}
