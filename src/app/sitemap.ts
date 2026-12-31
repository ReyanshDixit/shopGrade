import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { listPolicies } from "@/lib/policies";
import { listCategories } from "@/lib/services/product-service";
import { siteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/products`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/assistant`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/policies`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
  ];

  for (const policy of listPolicies()) {
    const updated = new Date(`${policy.updatedAt}T00:00:00.000Z`);
    entries.push({
      url: `${base}/policies/${policy.slug}`,
      lastModified: Number.isNaN(updated.getTime()) ? now : updated,
      changeFrequency: "monthly",
      priority: 0.5,
    });
  }

  try {
    const categories = await listCategories();
    for (const category of categories) {
      if (category.productCount <= 0) continue;
      entries.push({
        url: `${base}/products?category=${encodeURIComponent(category.slug)}`,
        lastModified: now,
        changeFrequency: "daily",
        priority: 0.7,
      });
    }
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "sitemap could not load categories",
    );
  }

  try {
    const products = await db().product.findMany({
      where: {
        status: "ACTIVE",
        catalogSource: { in: ["DEMO", "SUPPLIER"] },
      },
      select: { slug: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 5000,
    });
    for (const product of products) {
      entries.push({
        url: `${base}/products/${encodeURIComponent(product.slug)}`,
        lastModified: product.updatedAt,
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "sitemap could not load products",
    );
  }

  return entries;
}
