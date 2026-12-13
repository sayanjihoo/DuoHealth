import { dayPartOf, secondsToHHMM, type DayPart } from "./time";

/** A free window from GET /bookingavailability: seconds from midnight, [from, to). */
export interface AvailabilityWindow {
  from: number;
  to: number;
}

export interface StartTime {
  /** Seconds from MyDoc midnight. */
  seconds: number;
  /** "HH:MM" — the value POST /appointments expects in time_from. */
  time: string;
  part: DayPart;
}

export interface StartTimeOptions {
  /** Grid step in minutes (clinic setting `slot_step_min`). */
  stepMinutes?: number;
  /** Do not offer starts earlier than this (e.g. "now" when the day is today). */
  notBeforeSeconds?: number;
}

/**
 * /bookingavailability returns WINDOWS, not ready start times. Candidates are the window start
 * itself (so no gap is wasted after a previous visit) plus every grid point that still fits the
 * whole visit: start + duration ≤ window end. The step is DuoHealth's display setting.
 * MyDoc rechecks that the whole visit fits before accepting the supplied HH:MM.
 */
export function generateStartTimes(
  windows: readonly AvailabilityWindow[],
  durationSeconds: number,
  { stepMinutes = 15, notBeforeSeconds = 0 }: StartTimeOptions = {},
): StartTime[] {
  if (durationSeconds <= 0) throw new RangeError("Visit duration must be positive");
  const step = Math.max(5, stepMinutes) * 60;
  const starts = new Set<number>();

  for (const { from, to } of windows) {
    if (to <= from) continue;
    const lastStart = to - durationSeconds;
    if (lastStart < from) continue;
    starts.add(from);
    for (let t = Math.ceil(from / step) * step; t <= lastStart; t += step) starts.add(t);
  }

  return [...starts]
    .filter((s) => s >= notBeforeSeconds)
    .sort((a, b) => a - b)
    .map((seconds) => ({ seconds, time: secondsToHHMM(seconds), part: dayPartOf(seconds) }));
}
