/**
 * MyDoc speaks Asia/Almaty wall-clock time with a FIXED +05:00 offset and no suffix.
 * We never rely on the device tz database: older Android builds may still map
 * Asia/Almaty to UTC+6, which would shift every appointment by an hour.
 */
export const MYDOC_UTC_OFFSET_MINUTES = 5 * 60;
const OFFSET_MS = MYDOC_UTC_OFFSET_MINUTES * 60_000;
const SECONDS_PER_DAY = 24 * 60 * 60;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;
const HHMM_RE = /^(\d{1,2}):(\d{2})$/;
const DOB_RE = /^(\d{2})\.(\d{2})\.(\d{4})$/;

export type DayPart = "morning" | "day" | "evening";

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");
const int = (s: string | undefined): number => Number.parseInt(s ?? "0", 10);

/** Shifts an instant so that its UTC fields read as MyDoc wall-clock time. */
const toWall = (date: Date): Date => new Date(date.getTime() + OFFSET_MS);

function assertValidDate(date: Date, source: string): void {
  if (Number.isNaN(date.getTime())) throw new RangeError(`Invalid date: ${source}`);
}

/** "YYYY-MM-DD" in MyDoc time for an instant. */
export function formatMyDocDate(date: Date): string {
  assertValidDate(date, String(date));
  const w = toWall(date);
  return `${w.getUTCFullYear()}-${pad(w.getUTCMonth() + 1)}-${pad(w.getUTCDate())}`;
}

/** "HH:MM" in MyDoc time for an instant. */
export function formatMyDocTime(date: Date): string {
  assertValidDate(date, String(date));
  const w = toWall(date);
  return `${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}`;
}

/** "YYYY-MM-DD HH:MM:SS" — the format of last_update_time / update_after filters. */
export function formatMyDocDateTime(date: Date): string {
  const w = toWall(date);
  return `${formatMyDocDate(date)} ${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}:${pad(w.getUTCSeconds())}`;
}

/** Parses "YYYY-MM-DD HH:MM[:SS]" (MyDoc time) into an instant. */
export function parseMyDocDateTime(value: string): Date {
  const m = DATETIME_RE.exec(value.trim());
  if (!m) throw new RangeError(`Invalid MyDoc datetime: ${value}`);
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6]].map(int) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (h > 23 || mi > 59 || s > 59) throw new RangeError(`Invalid MyDoc datetime: ${value}`);
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi, s) - OFFSET_MS);
  if (formatMyDocDate(date) !== `${m[1]}-${m[2]}-${m[3]}`) {
    throw new RangeError(`Invalid MyDoc datetime: ${value}`);
  }
  return date;
}

/** True for a real calendar date in "YYYY-MM-DD". */
export function isMyDocDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const date = new Date(Date.UTC(int(m[1]), int(m[2]) - 1, int(m[3])));
  return (
    date.getUTCFullYear() === int(m[1]) &&
    date.getUTCMonth() + 1 === int(m[2]) &&
    date.getUTCDate() === int(m[3])
  );
}

/** Instant of a MyDoc day + "HH:MM" start time. */
export function myDocDayTimeToDate(day: string, hhmm: string): Date {
  return parseMyDocDateTime(`${day} ${normalizeHHMM(hhmm)}:00`);
}

/** Unix seconds → "YYYY-MM-DD" in MyDoc time. */
export function unixToMyDocDate(unixSeconds: number): string {
  return formatMyDocDate(new Date(unixSeconds * 1000));
}

/** Unix seconds → "HH:MM" in MyDoc time. */
export function unixToMyDocTime(unixSeconds: number): string {
  return formatMyDocTime(new Date(unixSeconds * 1000));
}

/** Unix seconds at MyDoc midnight of a "YYYY-MM-DD" day. */
export function myDocDateToUnix(day: string): number {
  if (!isMyDocDate(day)) throw new RangeError(`Invalid MyDoc date: ${day}`);
  return Math.floor(parseMyDocDateTime(`${day} 00:00:00`).getTime() / 1000);
}

/**
 * MyDoc returns `day` either as "YYYY-MM-DD", as "YYYY-MM-DD HH:MM:SS" or as unix seconds
 * (the /journal example uses unix). Normalises all of them to "YYYY-MM-DD".
 */
export function normalizeMyDocDay(value: string | number): string {
  if (typeof value === "number") return unixToMyDocDate(value);
  const trimmed = value.trim();
  if (/^\d{9,11}$/.test(trimmed)) return unixToMyDocDate(Number(trimmed));
  const datePart = trimmed.slice(0, 10);
  if (!isMyDocDate(datePart)) throw new RangeError(`Invalid MyDoc day: ${value}`);
  return datePart;
}

/**
 * MyDoc returns times as "HH:MM", "HH:MM:SS", seconds from midnight or unix seconds.
 * Normalises all of them to "HH:MM".
 */
export function normalizeMyDocTime(value: string | number): string {
  if (typeof value === "number") {
    return value >= SECONDS_PER_DAY * 2 ? unixToMyDocTime(value) : secondsToHHMM(value);
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return normalizeMyDocTime(Number(trimmed));
  return normalizeHHMM(trimmed.slice(0, 5));
}

/** Seconds from midnight → "HH:MM" (86400 → "24:00" for end-of-day windows). */
export function secondsToHHMM(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > SECONDS_PER_DAY) {
    throw new RangeError(`Seconds out of day range: ${seconds}`);
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${pad(h)}:${pad(m)}`;
}

/** "HH:MM" → seconds from midnight. */
export function hhmmToSeconds(hhmm: string): number {
  const m = HHMM_RE.exec(hhmm.trim());
  if (!m) throw new RangeError(`Invalid time: ${hhmm}`);
  const h = int(m[1]);
  const mi = int(m[2]);
  if (h > 24 || mi > 59 || (h === 24 && mi > 0)) throw new RangeError(`Invalid time: ${hhmm}`);
  return h * 3600 + mi * 60;
}

/** "9:05" → "09:05"; validates the value. */
export function normalizeHHMM(hhmm: string): string {
  return secondsToHHMM(hhmmToSeconds(hhmm));
}

/** "YYYY-MM-DD" → "dd.mm.YYYY" (date of birth format of POST /patients and /appointments). */
export function isoDateToMyDocDob(isoDate: string): string {
  if (!isMyDocDate(isoDate)) throw new RangeError(`Invalid date: ${isoDate}`);
  const [y, m, d] = isoDate.split("-");
  return `${d}.${m}.${y}`;
}

/** "dd.mm.YYYY" → "YYYY-MM-DD". */
export function myDocDobToIsoDate(dob: string): string {
  const m = DOB_RE.exec(dob.trim());
  if (!m) throw new RangeError(`Invalid date of birth: ${dob}`);
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  if (!isMyDocDate(iso)) throw new RangeError(`Invalid date of birth: ${dob}`);
  return iso;
}

/** Calendar arithmetic on "YYYY-MM-DD" (offset-independent). */
export function addDaysToMyDocDate(day: string, days: number): string {
  if (!isMyDocDate(day)) throw new RangeError(`Invalid MyDoc date: ${day}`);
  const [y, m, d] = day.split("-").map(int) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Today in MyDoc time. */
export function todayInMyDoc(now: Date = new Date()): string {
  return formatMyDocDate(now);
}

/** Seconds since MyDoc midnight for an instant. */
export function secondsSinceMyDocMidnight(now: Date = new Date()): number {
  const w = toWall(now);
  return w.getUTCHours() * 3600 + w.getUTCMinutes() * 60 + w.getUTCSeconds();
}

/** Morning < 12:00 ≤ day < 17:00 ≤ evening — used for the time chips in the booking wizard. */
export function dayPartOf(secondsFromMidnight: number): DayPart {
  if (secondsFromMidnight < 12 * 3600) return "morning";
  if (secondsFromMidnight < 17 * 3600) return "day";
  return "evening";
}
