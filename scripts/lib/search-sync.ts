import type { PrismaClient } from "@prisma/client";
import { isMeiliConfigured } from "../../src/lib/env";
import {
  ensureProductsIndex,
  getMeiliClient,
  productsIndexUid,
  syncProductsToSearch,
} from "../../src/lib/search/meili";

const BATCH_SIZE = 400;

/**
 * Pushes every ACTIVE product to Meilisearch. With `reset: true` the index is
 * emptied first so archived/deleted listings cannot linger in search results.
 */
export async function syncSearchIndex(
  prisma: PrismaClient,
  options: { reset?: boolean } = {},
): Promise<{ synced: number; reset: boolean } | null> {
  if (!isMeiliConfigured()) {
    console.log(
      "MEILISEARCH_URL not set; skipping search index sync (PostgreSQL full-text fallback is active).",
    );
    return null;
  }
  try {
    const meili = getMeiliClient();
    await ensureProductsIndex();
    if (options.reset && meili) {
      const index = meili.index(productsIndexUid());
      const task = await index.deleteAllDocuments();
      await meili.tasks.waitForTask(task.taskUid, { timeout: 60_000, interval: 200 });
    }
    const rows = await prisma.product.findMany({
      where: { status: "ACTIVE" },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
    const ids = rows.map((row) => row.id);
    let synced = 0;
    for (let index = 0; index < ids.length; index += BATCH_SIZE) {
      synced += await syncProductsToSearch(ids.slice(index, index + BATCH_SIZE));
    }
    console.log(
      `Meilisearch index synced with ${synced.toLocaleString("en-IN")} active products${options.reset ? " (index reset first)" : ""}.`,
    );
    return { synced, reset: Boolean(options.reset) };
  } catch (error) {
    console.warn(
      "Meilisearch sync failed; storefront will use PostgreSQL fallback until the next sync:",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}
