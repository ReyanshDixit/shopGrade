import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { assertSafeSeedTarget } from "../src/lib/catalog/seed-safety";
import { closeRedis } from "../src/lib/redis";
import { importDemoCatalog } from "./lib/catalog-import";
import { syncSearchIndex } from "./lib/search-sync";

const prisma = new PrismaClient();

/**
 * Imports / refreshes the dataset-backed ShopGrade demo catalog.
 *
 * Usage:
 *   pnpm catalog:import                 refresh dataset listings + clean legacy synthetic rows
 *   pnpm catalog:import --no-cleanup    keep legacy synthetic rows untouched
 *   pnpm catalog:import --no-refresh    only add products that are missing
 */
async function main(): Promise<void> {
  assertSafeSeedTarget();
  const args = new Set(process.argv.slice(2));
  const startedAt = Date.now();
  const summary = await importDemoCatalog(prisma, {
    datasetPath: process.env.SEED_DATASET_PATH || undefined,
    refresh: !args.has("--no-refresh") && process.env.SEED_REFRESH !== "false",
    cleanupLegacy: !args.has("--no-cleanup") && process.env.SEED_CLEANUP_LEGACY !== "false",
  });
  const search = await syncSearchIndex(prisma, { reset: true });
  const active = await prisma.product.count({ where: { status: "ACTIVE" } });

  console.log("");
  console.log(
    `Imported ${summary.productsCreated.toLocaleString("en-IN")} products (${summary.variantsCreated.toLocaleString("en-IN")} variants, ${summary.imagesCreated.toLocaleString("en-IN")} images) across ${summary.categories} categories`,
  );
  console.log(
    `Dataset size: ${summary.datasetProducts.toLocaleString("en-IN")} products; order-referenced products refreshed in place: ${summary.referencedKept}`,
  );
  if (summary.staleRemoved > 0 || summary.staleArchived > 0) {
    console.log(
      `Stale dataset rows: ${summary.staleRemoved} removed, ${summary.staleArchived} archived`,
    );
  }
  if (summary.legacyDeleted > 0 || summary.legacyArchived > 0) {
    console.log(
      `Legacy synthetic rows: ${summary.legacyDeleted.toLocaleString("en-IN")} removed, ${summary.legacyArchived} archived, ${summary.legacyCategoriesDeleted} empty legacy categories removed`,
    );
  }
  console.log(`Active products now: ${active.toLocaleString("en-IN")}`);
  console.log(
    `Search index: ${search ? `${search.synced.toLocaleString("en-IN")} active documents synced` : "skipped (MEILISEARCH_URL not configured)"}`,
  );
  console.log(`Done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s.`);
}

main()
  .catch((error) => {
    console.error("Catalog import failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeRedis().catch(() => undefined);
    await prisma.$disconnect();
  });
