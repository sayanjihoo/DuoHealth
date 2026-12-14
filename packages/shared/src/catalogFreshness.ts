import { formatMyDocDate, formatMyDocTime } from "./time";

/** Catalog data older than this is labelled as possibly out of date in the app. */
export const CATALOG_STALE_AFTER_MS = 15 * 60_000;

export interface CatalogFreshness {
  /** "14:05" in MyDoc time (UTC+5). */
  time: string;
  /** "YYYY-MM-DD" in MyDoc time; the app shows it when it is not today. */
  day: string;
  sameDay: boolean;
  stale: boolean;
}

/**
 * How old a catalog read is, for the line «Данные MyDoc на 14:05». A read that is too old, or a
 * time the app cannot parse, is reported as stale: unknown age is never shown as current.
 */
export function catalogFreshness(fetchedAt: string, now: Date = new Date()): CatalogFreshness {
  const at = new Date(fetchedAt);
  if (Number.isNaN(at.getTime())) {
    return { time: "—", day: formatMyDocDate(now), sameDay: false, stale: true };
  }
  const age = now.getTime() - at.getTime();
  return {
    time: formatMyDocTime(at),
    day: formatMyDocDate(at),
    sameDay: formatMyDocDate(at) === formatMyDocDate(now),
    // A clock skew into the future is tolerated up to a minute; beyond that it is suspicious.
    stale: age > CATALOG_STALE_AFTER_MS || age < -60_000,
  };
}
