import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { isOllamaConfigured } from "../src/lib/env";
import { backfillProductEmbeddings } from "../src/lib/ai/grade/embeddings";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  if (!isOllamaConfigured()) {
    console.log("OLLAMA_BASE_URL is not configured; embeddings skipped (lexical search stays active).");
    return;
  }
  const args = new Set(process.argv.slice(2));
  const summary = await backfillProductEmbeddings(prisma, { force: args.has("--force") });
  console.log(
    `Embeddings: scanned ${summary.scanned}, embedded ${summary.embedded}, skipped fresh ${summary.skippedFresh}, failed ${summary.failed}`,
  );
}

main()
  .catch((error) => {
    console.error("Embedding backfill failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
