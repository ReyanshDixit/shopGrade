import { randomUUID } from "node:crypto";
import { conflict } from "@/lib/errors";
import { isRedisConfigured } from "@/lib/env";
import { getRedis } from "@/lib/redis";

const releaseLua = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

const extendLua = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;

export interface LockHandle {
  key: string;
  token: string;
  release: () => Promise<void>;
  extend: (ttlMs: number) => Promise<boolean>;
}

const localLocks = new Map<string, { token: string; expiresAt: number }>();

export async function acquireLock(
  key: string,
  ttlMs: number,
): Promise<LockHandle | null> {
  const token = randomUUID();
  if (isRedisConfigured()) {
    const result = await getRedis().set(`lock:${key}`, token, "PX", ttlMs, "NX");
    if (result !== "OK") return null;
    return {
      key,
      token,
      async release() {
        await getRedis().eval(releaseLua, 1, `lock:${key}`, token);
      },
      async extend(nextTtlMs: number) {
        const extended = await getRedis().eval(
          extendLua,
          1,
          `lock:${key}`,
          token,
          nextTtlMs,
        );
        return extended === 1;
      },
    };
  }

  const now = Date.now();
  const existing = localLocks.get(key);
  if (existing && existing.expiresAt > now) return null;
  localLocks.set(key, { token, expiresAt: now + ttlMs });
  return {
    key,
    token,
    async release() {
      const current = localLocks.get(key);
      if (current?.token === token) localLocks.delete(key);
    },
    async extend(nextTtlMs: number) {
      const current = localLocks.get(key);
      if (current?.token !== token) return false;
      current.expiresAt = Date.now() + nextTtlMs;
      return true;
    },
  };
}

export async function withLock<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  const lock = await acquireLock(key, ttlMs);
  if (!lock) {
    throw conflict("Another operation is in progress. Retry in a moment.");
  }
  try {
    return await fn();
  } finally {
    await lock.release().catch(() => undefined);
  }
}
