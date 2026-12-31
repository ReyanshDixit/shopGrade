import { Prisma, type CatalogSource, type ProductStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { decimalToMinor } from "@/lib/money";
import { cacheAside, cacheDelete, cacheDeleteByPrefix, cacheTtl } from "@/lib/cache";
import { isPurchasableSource } from "@/lib/catalog/source";

export interface ProductCardDto {
  id: string;
  name: string;
  slug: string;
  brand: string;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  currency: string;
  rating: number;
  reviewCount: number;
  image: string | null;
  imageAlt: string;
  available: number;
  inStock: boolean;
  tags: string[];
  categoryName: string;
  categorySlug: string;
  catalogSource: CatalogSource;
  purchasable: boolean;
  defaultVariantId: string | null;
  variantCount: number;
}

export interface ProductVariantDto {
  id: string;
  sku: string;
  name: string;
  attributes: Record<string, string>;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  available: number;
  inStock: boolean;
}

export interface ProductDetailDto
  extends Omit<ProductCardDto, "available" | "inStock" | "defaultVariantId" | "variantCount"> {
  description: string;
  category: { id: string; name: string; slug: string };
  images: { id: string; url: string; alt: string }[];
  variants: ProductVariantDto[];
  specs: Record<string, string>;
  totalAvailable: number;
  inStock: boolean;
}

export const cardInclude = {
  category: { select: { name: true, slug: true } },
  images: {
    orderBy: { position: "asc" },
    skip: 0,
    take: 1,
    select: { url: true, alt: true },
  },
  variants: {
    where: { isActive: true },
    orderBy: { price: "asc" },
    select: {
      id: true,
      price: true,
      compareAtPrice: true,
      stock: true,
      reserved: true,
    },
  },
} satisfies Prisma.ProductInclude;

export type ProductCardPayload = Prisma.ProductGetPayload<{
  include: typeof cardInclude;
}>;

export function toProductCard(product: ProductCardPayload): ProductCardDto {
  const priceMinor = decimalToMinor(product.basePrice);
  const compareCandidates = product.variants
    .filter((variant) => decimalToMinor(variant.price) === priceMinor)
    .map((variant) => (variant.compareAtPrice ? decimalToMinor(variant.compareAtPrice) : null))
    .filter((value): value is number => value !== null && value > priceMinor)
    .sort((a, b) => a - b);
  const available = product.variants.reduce(
    (sum, variant) => sum + Math.max(0, variant.stock - variant.reserved),
    0,
  );
  const image = product.images[0];
  const purchasable = isPurchasableSource(product.catalogSource);
  const defaultVariant = purchasable
    ? product.variants
        .filter((variant) => variant.stock - variant.reserved > 0)
        .sort((a, b) => decimalToMinor(a.price) - decimalToMinor(b.price))[0]
    : undefined;
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    brand: product.brand,
    priceMinor,
    compareAtPriceMinor: compareCandidates[0] ?? null,
    currency: product.currency,
    rating: Number(product.rating),
    reviewCount: product.reviewCount,
    image: image?.url ?? null,
    imageAlt: image?.alt ?? product.name,
    available,
    inStock: available > 0,
    tags: product.tags,
    categoryName: product.category.name,
    categorySlug: product.category.slug,
    catalogSource: product.catalogSource,
    purchasable,
    defaultVariantId: defaultVariant?.id ?? null,
    variantCount: product.variants.length,
  };
}

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
      result[key] = String(raw);
    }
  }
  return result;
}

export async function getFeaturedProducts(limit = 8): Promise<ProductCardDto[]> {
  return cacheAside(`home:featured:${limit}`, cacheTtl.home, async () => {
    const products = await db().product.findMany({
      where: { status: "ACTIVE" },
      orderBy: [{ rating: "desc" }, { reviewCount: "desc" }, { createdAt: "desc" }],
      take: Math.min(limit, 24),
      include: cardInclude,
    });
    return products.map(toProductCard);
  });
}

export async function getNewArrivals(limit = 4): Promise<ProductCardDto[]> {
  const products = await db().product.findMany({
    where: { status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
    take: Math.min(limit, 24),
    include: cardInclude,
  });
  return products.map(toProductCard);
}

export async function getProductBySlug(slug: string): Promise<ProductDetailDto | null> {
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) return null;
  return cacheAside(`product:${slug}`, cacheTtl.product, async () => {
    const product = await db().product.findFirst({
      where: { slug, status: "ACTIVE" },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        images: {
          orderBy: { position: "asc" },
          select: { id: true, url: true, alt: true },
        },
        variants: {
          where: { isActive: true },
          orderBy: { price: "asc" },
          select: {
            id: true,
            sku: true,
            name: true,
            attributes: true,
            price: true,
            compareAtPrice: true,
            stock: true,
            reserved: true,
          },
        },
      },
    });
    if (!product) return null;
    const priceMinor = decimalToMinor(product.basePrice);
    const variants: ProductVariantDto[] = product.variants.map((variant) => {
      const available = Math.max(0, variant.stock - variant.reserved);
      const compareMinor = variant.compareAtPrice
        ? decimalToMinor(variant.compareAtPrice)
        : null;
      return {
        id: variant.id,
        sku: variant.sku,
        name: variant.name,
        attributes: asStringRecord(variant.attributes),
        priceMinor: decimalToMinor(variant.price),
        compareAtPriceMinor:
          compareMinor && compareMinor > decimalToMinor(variant.price) ? compareMinor : null,
        available,
        inStock: available > 0,
      };
    });
    const compareCandidates = variants
      .filter((variant) => variant.priceMinor === priceMinor)
      .map((variant) => variant.compareAtPriceMinor)
      .filter((value): value is number => value !== null)
      .sort((a, b) => a - b);
    const totalAvailable = variants.reduce((sum, variant) => sum + variant.available, 0);
    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      brand: product.brand,
      description: product.description,
      priceMinor,
      compareAtPriceMinor: compareCandidates[0] ?? null,
      currency: product.currency,
      rating: Number(product.rating),
      reviewCount: product.reviewCount,
      image: product.images[0]?.url ?? null,
      imageAlt: product.images[0]?.alt ?? product.name,
      tags: product.tags,
      categoryName: product.category.name,
      categorySlug: product.category.slug,
      catalogSource: product.catalogSource,
      purchasable: isPurchasableSource(product.catalogSource),
      category: product.category,
      images: product.images,
      variants,
      specs: asStringRecord(product.specs),
      totalAvailable,
      inStock: totalAvailable > 0,
    };
  });
}

export interface CategoryDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  productCount: number;
  image: string | null;
  imageAlt: string;
}

export async function listCategories(): Promise<CategoryDto[]> {
  return cacheAside("categories:all", cacheTtl.categories, async () => {
    const [categories, counts] = await Promise.all([
      db().category.findMany({
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          parentId: true,
          products: {
            where: { status: "ACTIVE" },
            orderBy: [{ rating: "desc" }, { reviewCount: "desc" }],
            take: 1,
            select: {
              name: true,
              images: {
                orderBy: { position: "asc" },
                take: 1,
                select: { url: true, alt: true },
              },
            },
          },
        },
      }),
      db().product.groupBy({
        by: ["categoryId"],
        where: { status: "ACTIVE" },
        _count: { _all: true },
      }),
    ]);
    const countMap = new Map(counts.map((row) => [row.categoryId, row._count._all]));
    return categories
      .filter((category) => category.parentId === null)
      .map((category) => {
        const sample = category.products[0];
        return {
          id: category.id,
          name: category.name,
          slug: category.slug,
          description: category.description,
          productCount: countMap.get(category.id) ?? 0,
          image: sample?.images[0]?.url ?? null,
          imageAlt: sample?.images[0]?.alt ?? sample?.name ?? category.name,
        };
      });
  });
}

export async function getRelatedProducts(
  categoryId: string,
  excludeProductId: string,
  limit = 4,
): Promise<ProductCardDto[]> {
  const products = await db().product.findMany({
    where: { status: "ACTIVE", categoryId, id: { not: excludeProductId } },
    orderBy: [{ rating: "desc" }, { reviewCount: "desc" }],
    take: Math.min(limit, 12),
    include: cardInclude,
  });
  return products.map(toProductCard);
}

export async function getCategoryOptions(): Promise<
  { id: string; name: string; slug: string }[]
> {
  return cacheAside("categories:options", cacheTtl.categories, async () => {
    return db().category.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    });
  });
}

export async function invalidateProductCache(slugs: (string | null | undefined)[] = []): Promise<void> {
  await Promise.all([
    ...slugs
      .filter((slug): slug is string => Boolean(slug))
      .map((slug) => cacheDelete([`product:${slug}`])),
    cacheDeleteByPrefix("products:"),
    cacheDeleteByPrefix("search:"),
    cacheDeleteByPrefix("facets:"),
    cacheDeleteByPrefix("home:"),
    cacheDeleteByPrefix("categories:"),
  ]);
}

export async function getAdminProduct(productId: string, sellerId?: string) {
  const product = await db().product.findFirst({
    where: { id: productId, ...(sellerId ? { sellerId } : {}) },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      images: { orderBy: { position: "asc" } },
      variants: { orderBy: { price: "asc" } },
    },
  });
  if (!product) throw notFound("Product not found");
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    brand: product.brand,
    status: product.status as ProductStatus,
    catalogSource: product.catalogSource,
    categoryId: product.categoryId,
    categoryName: product.category.name,
    tags: product.tags,
    basePriceMinor: decimalToMinor(product.basePrice),
    currency: product.currency,
    rating: Number(product.rating),
    reviewCount: product.reviewCount,
    sellerId: product.sellerId,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
    images: product.images.map((image) => ({
      id: image.id,
      url: image.url,
      alt: image.alt,
      status: image.status,
      width: image.width,
      height: image.height,
      position: image.position,
    })),
    variants: product.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      name: variant.name,
      priceMinor: decimalToMinor(variant.price),
      compareAtPriceMinor: variant.compareAtPrice
        ? decimalToMinor(variant.compareAtPrice)
        : null,
      stock: variant.stock,
      reserved: variant.reserved,
      isActive: variant.isActive,
      attributes: asStringRecord(variant.attributes),
    })),
  };
}
