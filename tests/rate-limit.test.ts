import { beforeEach, describe, expect, it } from "vitest";
import {
  enforceRateLimit,
  resetMemoryRateLimits,
  slidingWindowMemory,
} from "@/lib/rate-limit";

describe("slidingWindowMemory", () => {
  beforeEach(() => {
    resetMemoryRateLimits();
  });

  it("allows requests up to the limit and reports remaining quota", () => {
    const now = 1_000_000;
    const first = slidingWindowMemory("k1", 3, 60_000, now);
    expect(first).toMatchObject({ success: true, remaining: 2, limit: 3 });
    const second = slidingWindowMemory("k1", 3, 60_000, now + 1);
    expect(second).toMatchObject({ success: true, remaining: 1 });
    const third = slidingWindowMemory("k1", 3, 60_000, now + 2);
    expect(third).toMatchObject({ success: true, remaining: 0 });
  });

  it("blocks requests beyond the limit and reports retry-after", () => {
    const now = 2_000_000;
    for (let i = 0; i < 3; i += 1) {
      slidingWindowMemory("k2", 3, 60_000, now + i * 1000);
    }
    const blocked = slidingWindowMemory("k2", 3, 60_000, now + 5000);
    expect(blocked.success).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(55);
    expect(blocked.resetAtMs).toBe(now + 60_000);
  });

  it("forgets timestamps outside the window", () => {
    const now = 3_000_000;
    slidingWindowMemory("k3", 2, 10_000, now);
    slidingWindowMemory("k3", 2, 10_000, now + 1000);
    expect(slidingWindowMemory("k3", 2, 10_000, now + 2000).success).toBe(false);
    expect(slidingWindowMemory("k3", 2, 10_000, now + 11_000).success).toBe(true);
  });

  it("keeps separate counters per key", () => {
    const now = 4_000_000;
    slidingWindowMemory("a", 1, 60_000, now);
    expect(slidingWindowMemory("a", 1, 60_000, now).success).toBe(false);
    expect(slidingWindowMemory("b", 1, 60_000, now).success).toBe(true);
  });
});

describe("enforceRateLimit fallback", () => {
  beforeEach(() => {
    resetMemoryRateLimits();
    delete process.env.REDIS_URL;
  });

  it("throws a 429 ApiError once the in-memory bucket is exhausted", async () => {
    for (let i = 0; i < 2; i += 1) {
      const result = await enforceRateLimit({ key: "fallback-test", limit: 2, windowMs: 60_000 });
      expect(result.success).toBe(true);
    }
    await expect(
      enforceRateLimit({ key: "fallback-test", limit: 2, windowMs: 60_000 }),
    ).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED" });
  });
});
