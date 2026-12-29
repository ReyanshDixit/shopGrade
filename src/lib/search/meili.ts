import { MeiliSearch } from "meilisearch";
import { getEnv, isMeiliConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { decimalToMinor, toMinorUnits } from "@/lib/money";

export interface ProductSearchDocument {
  id: string;
  name: string;
  slug: string;
  brand: string;
  status: string;
  description: string;
  categoryName: string;
  categorySlug: string;
  tags: string[];
  basePrice: number;
  currency: string;
  rating: number;
  reviewCount: number;
  inStock: boolean;
  createdAt: number;
  image: string | null;
}

let client: MeiliSearch | null = null;

export function getMeiliClient(): MeiliSearch | null {
  if (!isMeiliConfigured()) return null;
  if (!client) {
    client = new MeiliSearch({
      host: getEnv().MEILISEARCH_URL ?? "",
      apiKey: getEnv().MEILISEARCH_API_KEY,
    });
  }
  return client;
}

export function productsIndexUid(): string {
  return getEnv().MEILISEARCH_INDEX;
}

export async function ensureProductsIndex(): Promise<void> {
  const meili = getMeiliClient();
  if (!meili) return;
  const uid = productsIndexUid();
  try {
    await meili.createIndex(uid, { primaryKey: "id" });
  } catch (error) {
    const code =
      typeof error === "object" && error && "code" in error
        ? String((error as { code?: unknown }).code)
        : "";
    if (code !== "index_already_exists") throw error;
  }
  const index = meili.index(uid);
  await index.updateSettings({
    searchableAttributes: [
      "name",
      "brand",
      "categoryName",
      "description",
      "tags",
    ],
    filterableAttributes: [
      "status",
      "categorySlug",
      "brand",
      "tags",
      "basePrice",
      "inStock",
    ],
    sortableAttributes: ["basePrice", "rating", "reviewCount", "createdAt"],
    faceting: { maxValuesPerFacet: 100 },
    pagination: { maxTotalHits: 20_000 },
    typoTolerance: { enabled: true, minWordSizeForTypos: { oneTypo: 5, twoTypos: 9 } },
    rankingRules: [
      "words",
      "typo",
      "proximity",
      "attribute",
      "sort",
      "exactness",
      "rating:desc",
    ],
  });
}

export async function buildSearchDocuments(
  productIds?: string[],
): Promise<{ documents: ProductSearchDocument[]; archivedIds: string[] }> {
  const products = await db().product.findMany({
    where: productIds ? { id: { in: productIds } } : undefined,
    include: {
      category: { select: { name: true, slug: true } },
      images: { orderBy: { position: "asc" }, take: 1, select: { url: true } },
      variants: { where: { isActive: true }, select: { stock: true, reserved: true } },
    },
  });
  const documents: ProductSearchDocument[] = [];
  const archivedIds: string[] = [];
  for (const product of products) {
    if (product.status !== "ACTIVE") {
      archivedIds.push(product.id);
      continue;
    }
    const inStock = product.variants.some(
      (variant) => variant.stock - variant.reserved > 0,
    );
    documents.push({
      id: product.id,
      name: product.name,
      slug: product.slug,
      brand: product.brand,
      status: product.status,
      description: product.description,
      categoryName: product.category.name,
      categorySlug: product.category.slug,
      tags: product.tags,
      basePrice: Number(product.basePrice),
      currency: product.currency,
      rating: Number(product.rating),
      reviewCount: product.reviewCount,
      inStock,
      createdAt: product.createdAt.getTime(),
      image: product.images[0]?.url ?? null,
    });
  }
  return { documents, archivedIds };
}

export async function syncProductsToSearch(productIds?: string[]): Promise<number> {
  const meili = getMeiliClient();
  if (!meili) return 0;
  await ensureProductsIndex();
  const index = meili.index(productsIndexUid());
  const { documents, archivedIds } = await buildSearchDocuments(productIds);
  if (documents.length > 0) {
    const task = await index.addDocuments(documents, { primaryKey: "id" });
    await meili.tasks.waitForTask(task.taskUid, { timeout: 60_000, interval: 200 });
  }
  if (archivedIds.length > 0) {
    const task = await index.deleteDocuments(archivedIds);
    await meili.tasks.waitForTask(task.taskUid, { timeout: 30_000, interval: 200 });
  }
  return documents.length;
}

export async function deleteProductFromSearch(productId: string): Promise<void> {
  const meili = getMeiliClient();
  if (!meili) return;
  try {
    await meili.index(productsIndexUid()).deleteDocument(productId);
  } catch (error) {
    logger.warn(
      { productId, err: error instanceof Error ? error.message : String(error) },
      "failed to delete product from search index",
    );
  }
}

export async function checkMeiliHealth(): Promise<boolean> {
  const meili = getMeiliClient();
  if (!meili) return false;
  try {
    const health = await meili.health();
    return health.status === "available";
  } catch {
    return false;
  }
}

export function searchDocumentPriceMinor(document: ProductSearchDocument): number {
  return toMinorUnits(document.basePrice);
}

export function assertPriceConsistency(minor: number, decimal: { toString(): string }): boolean {
  return decimalToMinor(decimal) === minor;
}
