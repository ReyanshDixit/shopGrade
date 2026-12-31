import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

export const EMBEDDING_DIMENSIONS = 768;
export const DEFAULT_EMBED_MODEL = "nomic-embed-text";

export interface EmbeddingOptions {
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ProductEmbeddingSource {
  name: string;
  brand: string;
  description: string;
  tags: string[];
  specs?: unknown;
  categoryName?: string;
  categoryPath?: string;
}

function resolveEmbedConfig(options: EmbeddingOptions = {}): {
  baseUrl: string;
  model: string;
  timeoutMs: number;
} | null {
  let env: ReturnType<typeof getEnv>;
  try {
    env = getEnv();
  } catch {
    return null;
  }
  const baseUrl = (options.baseUrl ?? env.OLLAMA_BASE_URL ?? "").replace(/\/+$/, "");
  if (!baseUrl) return null;
  return {
    baseUrl,
    model: options.model ?? env.OLLAMA_EMBED_MODEL ?? DEFAULT_EMBED_MODEL,
    timeoutMs: options.timeoutMs ?? env.OLLAMA_TIMEOUT_MS ?? 8_000,
  };
}

function normalizeVector(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== EMBEDDING_DIMENSIONS) return null;
  const vector = value.map((item) => Number(item));
  if (vector.some((item) => !Number.isFinite(item))) return null;
  return vector;
}

/**
 * Converts text to a 768-dimension vector using Ollama `nomic-embed-text`.
 * Returns null when Ollama is not configured or unavailable, so callers can
 * transparently fall back to lexical (BM25/full-text) retrieval.
 */
export async function embedText(text: string, options: EmbeddingOptions = {}): Promise<number[] | null> {
  const config = resolveEmbedConfig(options);
  if (!config) return null;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return null;
  const input = text.trim().slice(0, 8_000);
  if (!input) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    // Ollama >= 0.3 exposes /api/embed (batch-friendly); older builds use /api/embeddings.
    const response = await fetchImpl(`${config.baseUrl}/api/embed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: config.model, input }),
      signal: controller.signal,
    }).catch(() => null);
    if (response?.ok) {
      const payload = (await response.json()) as { embeddings?: unknown };
      if (Array.isArray(payload.embeddings) && payload.embeddings.length > 0) {
        const vector = normalizeVector(payload.embeddings[0]);
        if (vector) return vector;
      }
    }
    const legacy = await fetchImpl(`${config.baseUrl}/api/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: config.model, prompt: input }),
      signal: controller.signal,
    });
    if (!legacy.ok) return null;
    const legacyPayload = (await legacy.json()) as { embedding?: unknown };
    return normalizeVector(legacyPayload.embedding);
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "Ollama embedding request failed; falling back to lexical search",
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function embeddingToSqlLiteral(vector: number[]): string {
  return `[${vector.map((value) => (Number.isFinite(value) ? value.toFixed(7) : "0")).join(",")}]`;
}

export function productEmbeddingText(product: ProductEmbeddingSource): string {
  const attributes =
    product.specs && typeof product.specs === "object" && !Array.isArray(product.specs)
      ? Object.entries(product.specs as Record<string, unknown>)
          .map(([key, value]) => `${key}: ${String(value)}`)
          .join(", ")
      : "";
  return [
    product.name,
    `Brand: ${product.brand}`,
    product.categoryPath ? `Category: ${product.categoryPath.replace(/\//g, " > ")}` : "",
    product.categoryName ? `Category: ${product.categoryName}` : "",
    product.tags.length ? `Tags: ${product.tags.join(", ")}` : "",
    product.description,
    attributes ? `Attributes: ${attributes}` : "",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 8_000);
}

export function hashEmbeddingContent(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export async function upsertProductEmbedding(
  client: PrismaClient,
  input: { productId: string; model: string; contentHash: string; vector: number[] },
): Promise<void> {
  if (input.vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Embedding must have ${EMBEDDING_DIMENSIONS} dimensions`);
  }
  const literal = embeddingToSqlLiteral(input.vector);
  await client.$executeRawUnsafe(
    `INSERT INTO "ProductEmbedding" ("productId", "model", "dimensions", "contentHash", "embedding", "updatedAt")
     VALUES ($1, $2, $3, $4, $5::vector, NOW())
     ON CONFLICT ("productId") DO UPDATE SET
       "model" = EXCLUDED."model",
       "dimensions" = EXCLUDED."dimensions",
       "contentHash" = EXCLUDED."contentHash",
       "embedding" = EXCLUDED."embedding",
       "updatedAt" = NOW()`,
    input.productId,
    input.model,
    EMBEDDING_DIMENSIONS,
    input.contentHash,
    literal,
  );
}

export interface BackfillEmbeddingsSummary {
  scanned: number;
  embedded: number;
  skippedFresh: number;
  failed: number;
}

/**
 * Generates/refreshes product embeddings with Ollama. Safe to re-run: rows whose
 * content hash and model are unchanged are skipped.
 */
export async function backfillProductEmbeddings(
  client: PrismaClient = db(),
  options: { limit?: number; force?: boolean; batchSize?: number; embeddingOptions?: EmbeddingOptions } = {},
): Promise<BackfillEmbeddingsSummary> {
  const config = resolveEmbedConfig(options.embeddingOptions ?? {});
  const summary: BackfillEmbeddingsSummary = { scanned: 0, embedded: 0, skippedFresh: 0, failed: 0 };
  if (!config) return summary;
  const model = config.model;
  const batchSize = Math.max(1, Math.min(64, options.batchSize ?? 16));
  const products = await client.product.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      brand: true,
      description: true,
      tags: true,
      specs: true,
      category: { select: { name: true, slug: true, parent: { select: { slug: true, parent: { select: { slug: true } } } } } },
    },
    orderBy: { id: "asc" },
    ...(options.limit ? { take: options.limit } : {}),
  });
  let existing = new Map<string, { model: string; contentHash: string }>();
  try {
    const rows = await client.$queryRaw<{ productId: string; model: string; contentHash: string }[]>`
      SELECT "productId", "model", "contentHash" FROM "ProductEmbedding"
    `;
    existing = new Map(rows.map((row) => [row.productId, row]));
  } catch {
    existing = new Map();
  }

  const pending: { id: string; text: string; contentHash: string }[] = [];
  for (const product of products) {
    summary.scanned += 1;
    const path = [
      product.category.parent?.parent?.slug,
      product.category.parent?.slug,
      product.category.slug,
    ]
      .filter(Boolean)
      .join("/");
    const text = productEmbeddingText({
      name: product.name,
      brand: product.brand,
      description: product.description,
      tags: product.tags,
      specs: product.specs,
      categoryName: product.category.name,
      categoryPath: path,
    });
    const contentHash = hashEmbeddingContent(text);
    const current = existing.get(product.id);
    if (!options.force && current && current.model === model && current.contentHash === contentHash) {
      summary.skippedFresh += 1;
      continue;
    }
    pending.push({ id: product.id, text, contentHash });
  }

  for (let offset = 0; offset < pending.length; offset += batchSize) {
    const batch = pending.slice(offset, offset + batchSize);
    const results = await Promise.all(
      batch.map(async (item) => ({ item, vector: await embedText(item.text, options.embeddingOptions) })),
    );
    for (const { item, vector } of results) {
      if (!vector) {
        summary.failed += 1;
        continue;
      }
      try {
        await upsertProductEmbedding(client, {
          productId: item.id,
          model,
          contentHash: item.contentHash,
          vector,
        });
        summary.embedded += 1;
      } catch (error) {
        summary.failed += 1;
        logger.warn(
          { productId: item.id, err: error instanceof Error ? error.message : String(error) },
          "failed to store product embedding",
        );
      }
    }
  }
  return summary;
}
