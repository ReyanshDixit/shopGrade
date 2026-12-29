import { randomUUID } from "node:crypto";
import { getEnv, isRedisConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";
import { getRedis } from "@/lib/redis";
import { ApiError, serviceUnavailable } from "@/lib/errors";

export interface RateLimitOptions {
  key: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

interface MemoryBucket {
  timestamps: number[];
}

const memoryBuckets = new Map<string, MemoryBucket>();
let lastSweep = 0;

function sweepMemoryBuckets(now: number, windowMs: number): void {
  if (now - lastSweep < 10_000) return;
  lastSweep = now;
  const cutoff = now - windowMs;
  for (const [key, bucket] of memoryBuckets) {
    bucket.timestamps = bucket.timestamps.filter((stamp) => stamp > cutoff);
    if (bucket.timestamps.length === 0) memoryBuckets.delete(key);
  }
}

export function slidingWindowMemory(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): RateLimitResult {
  sweepMemoryBuckets(now, windowMs);
  const cutoff = now - windowMs;
  const bucket = memoryBuckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((stamp) => stamp > cutoff);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const resetAtMs = oldest + windowMs;
    memoryBuckets.set(key, bucket);
    return {
      success: false,
      limit,
      remaining: 0,
      resetAtMs,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    };
  }

  bucket.timestamps.push(now);
  memoryBuckets.set(key, bucket);
  return {
    success: true,
    limit,
    remaining: Math.max(0, limit - bucket.timestamps.length),
    resetAtMs: now + windowMs,
    retryAfterSeconds: 0,
  };
}

export function resetMemoryRateLimits(): void {
  memoryBuckets.clear();
  lastSweep = 0;
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local resetAt = now + window
  if oldest[2] then
    resetAt = tonumber(oldest[2]) + window
  end
  redis.call('PEXPIRE', key, window)
  return {0, 0, resetAt}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, limit - count - 1, now + window}
`;

export async function rateLimit(options: RateLimitOptions): Promise<RateLimitResult> {
  const { key, limit, windowMs } = options;
  const now = Date.now();
  if (isRedisConfigured()) {
    try {
      const raw = (await getRedis().eval(
        SLIDING_WINDOW_LUA,
        1,
        `rl:${key}`,
        now,
        windowMs,
        limit,
        `${now}-${randomUUID()}`,
      )) as [number, number, number];
      const success = raw[0] === 1;
      const resetAtMs = Number(raw[2]);
      return {
        success,
        limit,
        remaining: Number(raw[1]),
        resetAtMs,
        retryAfterSeconds: success
          ? 0
          : Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
      };
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error), key },
        "redis rate limiter unavailable, using local fallback",
      );
      if (getEnv().RATE_LIMIT_FAIL_CLOSED) {
        throw serviceUnavailable("Rate limiter unavailable");
      }
    }
  }
  return slidingWindowMemory(key, limit, windowMs, now);
}

export async function enforceRateLimit(
  options: RateLimitOptions,
): Promise<RateLimitResult> {
  const result = await rateLimit(options);
  if (!result.success) {
    throw new ApiError(429, "RATE_LIMITED", "Too many requests. Please slow down.", {
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": "0",
      },
    });
  }
  return result;
}
