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

const dispatchTimes = new WeakMap<Bottleneck, { minimum: number; last: number }>();

export function createClinicLimiter({
  minTimeMs,
  highWater = 40,
}: ClinicLimiterOptions): Bottleneck {
  const limiter = new Bottleneck({
    maxConcurrent: 1,
    minTime: minTimeMs,
    highWater,
    strategy: Bottleneck.strategy.OVERFLOW_PRIORITY,
  });
  dispatchTimes.set(limiter, { minimum: minTimeMs, last: Number.NEGATIVE_INFINITY });
  return limiter;
}

/** A delayed timer may shift a dispatch past its scheduled start. Measure the actual gap. */
export async function waitForDispatch(limiter: Bottleneck): Promise<void> {
  const clock = dispatchTimes.get(limiter);
  if (!clock || !clock.minimum) return;
  let remaining = clock.minimum - (performance.now() - clock.last);
  while (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, Math.ceil(remaining)));
    remaining = clock.minimum - (performance.now() - clock.last);
  }
  clock.last = performance.now();
}
/** Bottleneck rejects dropped jobs with this error. */
export function isDroppedByLimiter(error: unknown): boolean {
  return error instanceof Bottleneck.BottleneckError && /dropped/i.test(error.message);
}

export type { Bottleneck };
