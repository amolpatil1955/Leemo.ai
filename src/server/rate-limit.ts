/**
 * Sliding-window rate limiter.
 *
 * The default store is in-memory, which is correct for a single Node process
 * (`next start`, a container, a VM). On multi-instance/serverless platforms
 * each instance keeps its own window; plug a shared store (Redis, Upstash,
 * Vercel KV) into `RateLimitStore` for global limits. See README.
 */
export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  hit(key: string, limit: number, windowMs: number, now: number): RateLimitResult;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly hits = new Map<string, number[]>();
  private lastSweep = 0;

  constructor(private readonly maxKeys = 50_000) {}

  hit(key: string, limit: number, windowMs: number, now: number): RateLimitResult {
    this.sweep(now, windowMs);
    const cutoff = now - windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= limit) {
      this.hits.set(key, list);
      const retryAfterSeconds = Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
      return { ok: false, remaining: 0, retryAfterSeconds };
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > this.maxKeys) {
      // Drop the oldest key to bound memory under abuse.
      const first = this.hits.keys().next().value;
      if (first !== undefined) this.hits.delete(first);
    }
    return { ok: true, remaining: limit - list.length, retryAfterSeconds: 0 };
  }

  private sweep(now: number, windowMs: number): void {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [key, list] of this.hits) {
      if (!list.length || list[list.length - 1] <= now - Math.max(windowMs, 3_600_000)) this.hits.delete(key);
    }
  }
}

const globalStore = globalThis as unknown as { __leemoRateLimit?: RateLimitStore };

export function rateLimitStore(): RateLimitStore {
  globalStore.__leemoRateLimit ??= new MemoryRateLimitStore();
  return globalStore.__leemoRateLimit;
}

export function rateLimit(key: string, limit: number, windowSeconds: number, now = Date.now()): RateLimitResult {
  return rateLimitStore().hit(key, limit, windowSeconds * 1000, now);
}
