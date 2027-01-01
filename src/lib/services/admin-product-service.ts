import { randomBytes } from "node:crypto";
import { Prisma, type CatalogSource, type ProductStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { decimalToMinor } from "@/lib/money";
import { slugify } from "@/lib/utils";
import {
  getAdminProduct,
  invalidateProductCache,
} from "@/lib/services/product-service";
import { writeAuditLog } from "@/lib/services/audit-service";
import { enqueue, QUEUE_NAMES } from "@/lib/queue/client";
import { isRedisConfigured } from "@/lib/env";
import type { AppRole } from "@/lib/auth/types";
import type {
  AdminProductCreateInput,
  AdminProductUpdateInput,
} from "@/lib/validation/schemas";

export interface AdminActor {
  id: string;
  role: AppRole;
  ip?: string;
}

export interface AdminProductListItem {
  id: string;
  name: string;
  slug: string;
  brand: string;
  status: ProductStatus;
  catalogSource: CatalogSource;
  categoryName: string;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  stock: number;
  reserved: number;
  sku: string;
  image: string | null;
  imageAlt: string;
  updatedAt: string;
}

export async function listAdminProducts(
  actor: AdminActor,
  input: { q: string; status?: "DRAFT" | "ACTIVE" | "ARCHIVED"; page: number; limit: number },
): Promise<{
  products: AdminProductListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const where: Prisma.ProductWhereInput = {
    ...(actor.role === "SELLER" ? { sellerId: actor.id } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.q
      ? {
          OR: [
            { name: { contains: input.q, mode: "insensitive" } },
            { slug: { contains: input.q, mode: "insensitive" } },
            { brand: { contains: input.q, mode: "insensitive" } },
            {
              variants: {
                some: { sku: { contains: input.q, mode: "insensitive" } },
              },
            },
          ],
        }
      : {}),
  };
  const [products, total] = await Promise.all([
    db().product.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (input.page - 1) * input.limit,
      take: input.limit,
      include: {
        category: { select: { name: true } },
        images: { orderBy: { position: "asc" }, take: 1 },
        variants: { orderBy: { price: "asc" } },
      },
    }),
    db().product.count({ where }),
  ]);
  return {
    products: products.map((product) => {
      const firstVariant = product.variants[0];
      return {
        id: product.id,
        name: product.name,
        slug: product.slug,
        brand: product.brand,
        status: product.status,
        catalogSource: product.catalogSource,
        categoryName: product.category.name,
        priceMinor: decimalToMinor(product.basePrice),
        compareAtPriceMinor: firstVariant?.compareAtPrice
          ? decimalToMinor(firstVariant.compareAtPrice)
          : null,
        stock: product.variants.reduce((sum, variant) => sum + variant.stock, 0),
        reserved: product.variants.reduce((sum, variant) => sum + variant.reserved, 0),
        sku: firstVariant?.sku ?? "",
        image: product.images[0]?.url ?? null,
        imageAlt: product.images[0]?.alt ?? product.name,
        updatedAt: product.updatedAt.toISOString(),
      };
    }),
    total,
    page: input.page,
    limit: input.limit,
    totalPages: Math.max(1, Math.ceil(total / input.limit)),
  };
}

async function uniqueGeneratedSlug(name: string): Promise<string> {
  const base = slugify(name) || "product";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const suffix = randomBytes(3).toString("hex");
    const candidate = `${base.slice(0, 72)}-${suffix}`;
    const existing = await db().product.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }
  return `${base.slice(0, 64)}-${randomBytes(8).toString("hex")}`;
}

async function assertCategoryExists(categoryId: string): Promise<void> {
  const category = await db().category.findUnique({
    where: { id: categoryId },
    select: { id: true },
  });
  if (!category) throw badRequest("Selected category does not exist");
}

async function scheduleSearchSync(
  productId: string,
  action: "upsert" | "delete",
): Promise<void> {
  if (!isRedisConfigured()) return;
  await enqueue(
    QUEUE_NAMES.searchSync,
    action,
    { productId, action },
    { jobId: `search-${productId}-${Date.now()}` },
  );
}

export async function createAdminProduct(
  actor: AdminActor,
  input: AdminProductCreateInput,
) {
  await assertCategoryExists(input.categoryId);
  if (input.compareAtPrice !== undefined && input.compareAtPrice <= input.price) {
    throw badRequest("Compare-at price must be higher than the selling price");
  }
  const slug = input.slug ?? (await uniqueGeneratedSlug(input.name));

  const product = await db().product.create({
    data: {
      name: input.name,
      slug,
      description: input.description,
      brand: input.brand,
      status: input.status,
      catalogSource: input.catalogSource,
      categoryId: input.categoryId,
      sellerId: actor.role === "SELLER" ? actor.id : null,
      basePrice: input.price.toFixed(2),
      currency: "INR",
      tags: input.tags,
      specs: { Brand: input.brand, SKU: input.sku },
      variants: {
        create: {
          sku: input.sku,
          name: "Default",
          price: input.price.toFixed(2),
          compareAtPrice: input.compareAtPrice ? input.compareAtPrice.toFixed(2) : null,
          stock: input.stock,
          weightGrams: input.weightGrams,
        },
      },
    },
    select: { id: true, slug: true, status: true },
  });

  await writeAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "product.create",
    entityType: "Product",
    entityId: product.id,
    metadata: { name: input.name, status: input.status },
    ip: actor.ip,
  });
  await invalidateProductCache([product.slug]);
  await scheduleSearchSync(
    product.id,
    product.status === "ACTIVE" ? "upsert" : "delete",
  );
  return getAdminProduct(product.id, actor.role === "SELLER" ? actor.id : undefined);
}

export async function updateAdminProduct(
  actor: AdminActor,
  productId: string,
  input: AdminProductUpdateInput,
) {
  const scope = actor.role === "SELLER" ? { sellerId: actor.id } : {};
  const existing = await db().product.findFirst({
    where: { id: productId, ...scope },
    include: { variants: { orderBy: { price: "asc" } } },
  });
  if (!existing) throw notFound("Product not found");
  if (input.categoryId) await assertCategoryExists(input.categoryId);

  const defaultVariant = existing.variants[0];
  const nextPrice = input.price;
  const explicitCompareAt = input.compareAtPrice;
  const currentCompareAt = defaultVariant?.compareAtPrice
    ? decimalToMinor(defaultVariant.compareAtPrice)
    : null;
  const rawNextCompareAt =
    explicitCompareAt === undefined
      ? currentCompareAt
      : explicitCompareAt === null
        ? null
        : Math.round(explicitCompareAt * 100);
  const nextPriceMinor =
    nextPrice !== undefined ? Math.round(nextPrice * 100) : decimalToMinor(existing.basePrice);
  let nextCompareAt: number | null = rawNextCompareAt;
  if (nextCompareAt !== null && nextCompareAt <= nextPriceMinor) {
    if (explicitCompareAt !== undefined) {
      throw badRequest("Compare-at price must be higher than the selling price");
    }
    nextCompareAt = null;
  }

  if (input.slug && input.slug !== existing.slug) {
    const slugOwner = await db().product.findUnique({
      where: { slug: input.slug },
      select: { id: true },
    });
    if (slugOwner && slugOwner.id !== productId) {
      throw conflict("A product with this slug already exists");
    }
  }
  if (input.stock !== undefined && defaultVariant) {
    if (input.stock < defaultVariant.reserved) {
      throw conflict(
        `Stock cannot be lower than reserved units (${defaultVariant.reserved})`,
      );
    }
  }

  const finalStatus = input.status ?? existing.status;
  const finalSlug = input.slug ?? existing.slug;

  await db().$transaction(async (tx) => {
    const productRows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Product" WHERE "id" = ${productId} FOR UPDATE
    `;
    if (!productRows.length) throw notFound("Product not found");
    if (input.stock !== undefined && defaultVariant) {
      const variantRows = await tx.$queryRaw<{ reserved: number }[]>`
        SELECT "reserved"
        FROM "ProductVariant"
        WHERE "id" = ${defaultVariant.id}
        FOR UPDATE
      `;
      const currentReserved = variantRows[0]?.reserved;
      if (currentReserved === undefined) {
        throw notFound("Product variant not found");
      }
      if (input.stock < currentReserved) {
        throw conflict(
          `Stock cannot be lower than reserved units (${currentReserved})`,
        );
      }
    }

    await tx.product.update({
      where: { id: productId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.brand !== undefined ? { brand: input.brand } : {}),
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.catalogSource !== undefined ? { catalogSource: input.catalogSource } : {}),
        ...(input.tags !== undefined ? { tags: input.tags } : {}),
        ...(nextPrice !== undefined || explicitCompareAt !== undefined
          ? { basePrice: (nextPriceMinor / 100).toFixed(2) }
          : {}),
      },
    });
    if (defaultVariant) {
      await tx.productVariant.update({
        where: { id: defaultVariant.id },
        data: {
          ...(input.sku !== undefined ? { sku: input.sku } : {}),
          ...(nextPrice !== undefined || explicitCompareAt !== undefined
            ? {
                price: (nextPriceMinor / 100).toFixed(2),
                compareAtPrice: nextCompareAt !== null ? (nextCompareAt / 100).toFixed(2) : null,
              }
            : {}),
          ...(input.stock !== undefined ? { stock: input.stock } : {}),
          ...(input.weightGrams !== undefined ? { weightGrams: input.weightGrams } : {}),
        },
      });
    }
  });

  await writeAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "product.update",
    entityType: "Product",
    entityId: productId,
    metadata: { fields: Object.keys(input) },
    ip: actor.ip,
  });
  await invalidateProductCache([existing.slug, finalSlug]);
  await scheduleSearchSync(productId, finalStatus === "ACTIVE" ? "upsert" : "delete");
  return getAdminProduct(productId, actor.role === "SELLER" ? actor.id : undefined);
}

export async function registerProductImage(
  actor: AdminActor,
  productId: string,
  input: { key: string; alt?: string; position?: number },
): Promise<{ imageId: string; status: "PENDING"; key: string }> {
  const scope = actor.role === "SELLER" ? { sellerId: actor.id } : {};
  const product = await db().product.findFirst({
    where: { id: productId, ...scope },
    select: { id: true, name: true, slug: true },
  });
  if (!product) throw notFound("Product not found");
  const expectedPrefix = `products/${productId}/`;
  if (!input.key.startsWith(expectedPrefix)) {
    throw badRequest("Object key does not belong to this product");
  }
  const existingImage = await db().productImage.findFirst({
    where: { productId, sourceKey: input.key },
    select: { id: true, status: true },
  });
  if (existingImage) {
    return {
      imageId: existingImage.id,
      status: "PENDING",
      key: input.key,
    };
  }
  const image = await db().productImage.create({
    data: {
      productId,
      url: "",
      sourceKey: input.key,
      alt: input.alt?.trim() || product.name,
      position: input.position ?? 10,
      status: "PENDING",
    },
    select: { id: true },
  });
  await writeAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "product.image.upload",
    entityType: "ProductImage",
    entityId: image.id,
    metadata: { productId, key: input.key },
    ip: actor.ip,
  });
  return { imageId: image.id, status: "PENDING", key: input.key };
}
