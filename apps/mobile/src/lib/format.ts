import { addDaysToMyDocDate, todayInMyDoc, type AppointmentStatus } from "@mydoc/shared";
import i18n from "i18next";
import { N_, tr } from "@/i18n/tr";

// i18n-skip: calendar words of both languages, chosen by calendar() below.
/** Calendar words per language: Kazakh dates read «12 желтоқсан, жұма», Russian «пятница, 12 декабря». */
const CALENDAR = {
  ru: {
    weekdaysShort: ["вс", "пн", "вт", "ср", "чт", "пт", "сб"],
    weekdays: ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"],
    months: [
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
    ],
    monthsShort: [
      "янв",
      "фев",
      "мар",
      "апр",
      "мая",
      "июн",
      "июл",
      "авг",
      "сен",
      "окт",
      "ноя",
      "дек",
    ],
    dayStrip: ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"],
  },
  kk: {
    weekdaysShort: ["жс", "дс", "сс", "ср", "бс", "жм", "сб"],
    weekdays: ["жексенбі", "дүйсенбі", "сейсенбі", "сәрсенбі", "бейсенбі", "жұма", "сенбі"],
    months: [
      "қаңтар",
      "ақпан",
      "наурыз",
      "сәуір",
      "мамыр",
      "маусым",
      "шілде",
      "тамыз",
      "қыркүйек",
      "қазан",
      "қараша",
      "желтоқсан",
    ],
    monthsShort: [
      "қаң",
      "ақп",
      "нау",
      "сәу",
      "мам",
      "мау",
      "шіл",
      "там",
      "қыр",
      "қаз",
      "қар",
      "жел",
    ],
    dayStrip: ["Жс", "Дс", "Сс", "Ср", "Бс", "Жм", "Сб"],
  },
} as const;

export function calendar() {
  return i18n.language === "kk" ? CALENDAR.kk : CALENDAR.ru;
}

function parts(day: string) {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  // Calendar maths in UTC: the device time zone never shifts a MyDoc date.
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, weekday };
}

/** "12 декабря", "Сегодня", "Завтра" — relative to MyDoc today (UTC+5). */
export function formatDay(day: string, { withWeekday = false } = {}): string {
  const today = todayInMyDoc();
  if (day === today) return tr("Сегодня");
  if (day === addDaysToMyDocDate(today, 1)) return tr("Завтра");
  const { y, m, d, weekday } = parts(day);
  const cal = calendar();
  const year = Number(today.slice(0, 4)) === y ? "" : ` ${y}`;
  const base = `${d} ${cal.months[m - 1]}${year}`;
  return withWeekday ? `${base}, ${cal.weekdaysShort[weekday]}` : base;
}

/** "пятница, 12 декабря" / "12 желтоқсан, жұма" */
export function formatDayLong(day: string): string {
  const { y, m, d, weekday } = parts(day);
  const cal = calendar();
  const today = todayInMyDoc();
  const year = Number(today.slice(0, 4)) === y ? "" : ` ${y}`;
  const date = `${d} ${cal.months[m - 1]}${year}`;
  return i18n.language === "kk"
    ? `${date}, ${cal.weekdays[weekday]}`
    : `${cal.weekdays[weekday]}, ${date}`;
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
  return tr("от {{v0}}", { v0: formatMoney(min) });
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return tr("{{minutes}} мин", { minutes });
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? tr("{{h}} ч {{m}} мин", { h, m }) : tr("{{h}} ч", { h });
}

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  waiting: N_("Ожидает приёма"),
  confirmed: N_("Подтверждена"),
  prepaid: N_("Есть предоплата"),
  came: N_("Приём состоялся"),
  noShow: N_("Неявка"),
  cancelled: N_("Отменена"),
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
