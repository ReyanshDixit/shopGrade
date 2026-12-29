import { getEnv, isRedisConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";
import { getRedis } from "@/lib/redis";

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!isRedisConfigured()) return null;
  try {
    const raw = await getRedis().get(`cache:${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), key },
      "cache read failed",
    );
    return null;
  }
}

export async function cacheSet(
  key: string,
  value: unknown,
  ttlSeconds: number,
): Promise<void> {
  if (!isRedisConfigured()) return;
  try {
    const jitter = Math.floor(Math.random() * Math.min(30, ttlSeconds * 0.1));
    await getRedis().set(
      `cache:${key}`,
      JSON.stringify(value),
      "EX",
      Math.max(1, ttlSeconds + jitter),
    );
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), key },
      "cache write failed",
    );
  }
}

export async function cacheAside<T>(
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
): Promise<T> {
  const cached = await cacheGet<T>(key);
  if (cached !== null) return cached;
  const fresh = await loader();
  await cacheSet(key, fresh, ttlSeconds);
  return fresh;
}

export async function cacheDelete(keys: string[]): Promise<void> {
  if (!isRedisConfigured() || keys.length === 0) return;
  try {
    await getRedis().del(...keys.map((key) => `cache:${key}`));
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "cache delete failed",
    );
  }
}

export async function cacheDeleteByPrefix(prefix: string): Promise<void> {
  if (!isRedisConfigured()) return;
  try {
    const redis = getRedis();
    let cursor = "0";
    do {
      const [nextCursor, keys] = await redis.scan(
        cursor,
        "MATCH",
        `cache:${prefix}*`,
        "COUNT",
        200,
      );
      cursor = nextCursor;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), prefix },
      "cache prefix delete failed",
    );
  }
}

export const cacheTtl = {
  product: 60,
  productList: 30,
  categories: 300,
  facets: 60,
  home: 60,
  session: 30,
} as const;

export function searchCacheTtl(): number {
  return getEnv().NODE_ENV === "test" ? 1 : 30;
}
