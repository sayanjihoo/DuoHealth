import { addDaysToMyDocDate, todayInMyDoc, type AppointmentStatus } from "@mydoc/shared";

const WEEKDAYS_SHORT = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const WEEKDAYS = [
  "воскресенье",
  "понедельник",
  "вторник",
  "среда",
  "четверг",
  "пятница",
  "суббота",
];
const MONTHS_GEN = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

function parts(day: string) {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  // Calendar maths in UTC: the device time zone never shifts a MyDoc date.
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, weekday };
}

/** "12 декабря", "Сегодня", "Завтра" — relative to MyDoc today (UTC+5). */
export function formatDay(day: string, { withWeekday = false } = {}): string {
  const today = todayInMyDoc();
  if (day === today) return "Сегодня";
  if (day === addDaysToMyDocDate(today, 1)) return "Завтра";
  const { y, m, d, weekday } = parts(day);
  const year = Number(today.slice(0, 4)) === y ? "" : ` ${y}`;
  const base = `${d} ${MONTHS_GEN[m - 1]}${year}`;
  return withWeekday ? `${base}, ${WEEKDAYS_SHORT[weekday]}` : base;
}

/** "пятница, 12 декабря" */
export function formatDayLong(day: string): string {
  const { y, m, d, weekday } = parts(day);
  const today = todayInMyDoc();
  const year = Number(today.slice(0, 4)) === y ? "" : ` ${y}`;
  return `${WEEKDAYS[weekday]}, ${d} ${MONTHS_GEN[m - 1]}${year}`;
}

/** Narrow no-break space (thousands) and no-break space (before ₸) — never split on a line end. */
const THIN_NBSP = String.fromCharCode(0x202f);
const NBSP = String.fromCharCode(0x00a0);
const MINUS = String.fromCharCode(0x2212);

/** 12000 → "12 000 ₸" */
export function formatMoney(amount: number): string {
  const rounded = Math.round(amount);
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, THIN_NBSP);
  return `${rounded < 0 ? MINUS : ""}${digits}${NBSP}₸`;
}

export function formatPriceRange(min: number, max: number): string {
  if (!max || min === max) return formatMoney(min || max);
  return `от ${formatMoney(min)}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} мин`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
}

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  waiting: "Ожидает приёма",
  confirmed: "Подтверждена",
  prepaid: "Есть предоплата",
  came: "Приём состоялся",
  noShow: "Неявка",
  cancelled: "Отменена",
};

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info";

export const STATUS_TONE: Record<AppointmentStatus, StatusTone> = {
  waiting: "info",
  confirmed: "success",
  prepaid: "success",
  came: "neutral",
  noShow: "warning",
  cancelled: "danger",
};

/** "Иванов Сергей Петрович" → "Иванов С. П." for tight rows. */
export function shortName(full: string): string {
  const [last, ...rest] = full.trim().split(/\s+/);
  if (!last || rest.length === 0) return full;
  return `${last} ${rest.map((p) => `${p[0]}.`).join(" ")}`;
}
