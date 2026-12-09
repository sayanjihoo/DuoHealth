import Bottleneck from "bottleneck";

/**
 * MyDoc allows ONE request per 2 seconds per subscriber token, and the response on overflow is
 * not documented. So every clinic (= token) gets its own strictly serial queue and we never rely
 * on the server to push back.
 */

/** Bottleneck priorities: lower number runs first. */
export const PRIORITY = {
  /** A user is waiting: slots, booking, schedule. */
  interactive: 1,
  /** Normal reads: lists, history. */
  normal: 4,
  /** Sync worker, cache warm-up, waitlist checks — dropped first on overload. */
  background: 8,
} as const;
export type Priority = (typeof PRIORITY)[keyof typeof PRIORITY];

export interface ClinicLimiterOptions {
  /** Minimum gap between request starts, ms (MYDOC_MIN_TIME_MS, default 2000). */
  minTimeMs: number;
  /** Queue size after which the lowest-priority jobs are dropped. */
  highWater?: number;
}

export function createClinicLimiter({
  minTimeMs,
  highWater = 40,
}: ClinicLimiterOptions): Bottleneck {
  return new Bottleneck({
    maxConcurrent: 1,
    minTime: minTimeMs,
    highWater,
    strategy: Bottleneck.strategy.OVERFLOW_PRIORITY,
  });
}

/** Bottleneck rejects dropped jobs with this error. */
export function isDroppedByLimiter(error: unknown): boolean {
  return error instanceof Bottleneck.BottleneckError && /dropped/i.test(error.message);
}

export type { Bottleneck };
