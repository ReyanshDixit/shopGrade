import "dotenv/config";
import { db } from "@/lib/db";
import { isMeiliConfigured } from "@/lib/env";
import { ensureProductsIndex, syncProductsToSearch } from "@/lib/search/meili";

const BATCH_SIZE = 500;

async function main(): Promise<void> {
  if (!isMeiliConfigured()) {
    throw new Error("MEILISEARCH_URL is not configured; nothing to reindex");
  }
  await ensureProductsIndex();
  let cursor: string | null = null;
  let products = 0;
  let indexed = 0;
  for (;;) {
    const rows: { id: string }[] = await db().product.findMany({
      select: { id: true },
      orderBy: { id: "asc" },
      take: BATCH_SIZE,
      ...(cursor ? { where: { id: { gt: cursor } } } : {}),
    });
    if (rows.length === 0) break;
    const ids = rows.map((row) => row.id);
    indexed += await syncProductsToSearch(ids);
    products += ids.length;
    cursor = ids[ids.length - 1] ?? null;
    console.log(`reindexed ${products} products (${indexed} active documents so far)`);
    if (rows.length < BATCH_SIZE) break;
  }
  console.log(`done: scanned ${products} products, ${indexed} active documents indexed`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db().$disconnect();
  });
