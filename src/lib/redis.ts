import Redis from "ioredis";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

const globalForRedis = globalThis as unknown as {
  __shopgradeRedis?: Redis;
};

export function getRedis(): Redis {
  const url = getEnv().REDIS_URL;
  if (!url) {
    throw new Error("REDIS_URL is not configured");
  }
  if (!globalForRedis.__shopgradeRedis) {
    const client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      connectTimeout: 2_000,
      enableReadyCheck: true,
      retryStrategy(times) {
        return Math.min(times * 200, 2_000);
      },
    });
    client.on("error", (error) => {
      logger.warn({ err: { message: error.message } }, "redis connection error");
    });
    globalForRedis.__shopgradeRedis = client;
  }
  return globalForRedis.__shopgradeRedis;
}

export async function checkRedis(): Promise<boolean> {
  try {
    const result = await getRedis().ping();
    return result === "PONG";
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  const client = globalForRedis.__shopgradeRedis;
  if (client) {
    await client.quit().catch(() => client.disconnect());
    globalForRedis.__shopgradeRedis = undefined;
  }
}
