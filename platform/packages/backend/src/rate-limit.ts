export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Epoch ms when the oldest hit in the current window expires. */
  resetAt: number;
  /** Whole seconds a rejected caller should wait before retrying (>= 1 when denied). */
  retryAfterSeconds: number;
}

export type RateLimitRoute = "trpc" | "fetchStore" | "billingWebhook";

/**
 * In-memory sliding-window rate limiter.
 *
 * Each key (for example `trpc:ip:127.0.0.1` or `trpc:workspace:ws_123`) stores
 * the timestamps of accepted requests inside the current window. Rejected
 * requests are not recorded, so a caller that keeps hammering still recovers
 * as soon as the oldest accepted request ages out. The clock is injectable so
 * tests are deterministic.
 */
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private operations = 0;

  constructor(private readonly now: () => number = () => Date.now()) {}

  check(key: string, limit: number, windowMs: number): RateLimitDecision {
    const current = this.now();
    const cutoff = current - windowMs;
    this.operations += 1;
    if (this.operations % 1024 === 0) this.sweep(cutoff);
    const timestamps = this.hits.get(key) ?? [];
    let firstValid = 0;
    while (firstValid < timestamps.length && timestamps[firstValid]! <= cutoff) firstValid += 1;
    const active = firstValid > 0 ? timestamps.slice(firstValid) : timestamps;
    if (active.length >= limit) {
      if (active !== timestamps) this.hits.set(key, active);
      const oldest = active[0] ?? current;
      const resetAt = oldest + windowMs;
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAt,
        retryAfterSeconds: Math.max(1, Math.ceil((resetAt - current) / 1000)),
      };
    }
    active.push(current);
    this.hits.set(key, active);
    const oldest = active[0] ?? current;
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - active.length),
      resetAt: oldest + windowMs,
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string): void {
    if (key === undefined) this.hits.clear();
    else this.hits.delete(key);
  }

  /** Number of tracked keys; exposed for tests and diagnostics. */
  size(): number {
    return this.hits.size;
  }

  private sweep(cutoff: number): void {
    for (const [key, timestamps] of this.hits.entries()) {
      const last = timestamps[timestamps.length - 1];
      if (last === undefined || last <= cutoff) this.hits.delete(key);
    }
  }
}
