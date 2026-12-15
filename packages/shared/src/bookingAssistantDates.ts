import { addDaysToMyDocDate, isMyDocDate } from "./time";

const weekdayNames = [
  "воскресень\\p{L}*|жексенбі\\p{L}*",
  "понедельник\\p{L}*|дүйсенбі\\p{L}*",
  "вторник\\p{L}*|сейсенбі\\p{L}*",
  "сред[ауеы]|сәрсенбі\\p{L}*",
  "четверг\\p{L}*|бейсенбі\\p{L}*",
  "пятниц\\p{L}*|жұма\\p{L}*",
  "суббот\\p{L}*|сенбі\\p{L}*",
];
const weekday = `(?:${weekdayNames.join("|")})`;
const weekdayMatchers = weekdayNames.map((name) => new RegExp(`^(?:${name})$`, "u"));
const weekdayIndex = (name: string) => weekdayMatchers.findIndex((pattern) => pattern.test(name));
export const bookingWeekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const weekend = /выходн\p{L}*|демалыс күн\p{L}*/u;
const week = /следующ\p{L}*\s+недел\p{L}*|келесі\s+апта\p{L}*/u;
const relative: [RegExp, number][] = [
  [/(?<!\p{L})(?:послезавтр[ао]|бүрсігүні|бурсигуни)(?!\p{L})/u, 2],
  [/(?<!\p{L})(?:завтр[ао]|зафтр[ао]|ертең|ертен)(?!\p{L})/u, 1],
  [
    /(?<!\p{L})(?:сегодня|сегодя|сегоня|севодня|сиводня|седня|сёдня|бүгін|бугин|бүгин)(?!\p{L})/u,
    0,
  ],
];
const explicitDates =
  /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|(?<![\d.])\d{1,2}\.\d{1,2}(?:\.\d{4})?(?![\d.])/g;

export type BookingDates = { from: string; to: string; excludedWeekdays?: number[] };

function readDate(value: string, today: string): string {
  if (value.includes("-")) return value;
  const [day, month, year] = value.split(".");
  const suffix = `${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
  const inYear = `${year ?? today.slice(0, 4)}-${suffix}`;
  // A yearless date near New Year can refer to the next year. The normal horizon still applies.
  return !year && inYear < today ? `${Number(today.slice(0, 4)) + 1}-${suffix}` : inYear;
}

export function parseBookingDates(
  text: string,
  today: string,
): (BookingDates & { rest: string }) | null {
  let rest = text;
  const excluded = new Set<number>();
  const exclude = new RegExp(
    `(?<!\\p{L})(?:не|кроме)\\s+(?:(?:в|во)\\s+)?(${weekday})(?!\\p{L})|(?<!\\p{L})(${weekday})(?:\\s+күні)?\\s+емес(?!\\p{L})`,
    "gu",
  );
  const excludePair = new RegExp(
    `(?<!\\p{L})(?:не|кроме)\\s+(?:(?:в|во)\\s+)?(${weekday})\\s+(?:и|или)\\s+(?:(?:в|во)\\s+)?(${weekday})(?!\\p{L})`,
    "gu",
  );
  rest = rest.replace(excludePair, (_match, first: string, second: string) => {
    excluded.add(weekdayIndex(first));
    excluded.add(weekdayIndex(second));
    return " ";
  });
  rest = rest.replace(exclude, (_match, russian?: string, kazakh?: string) => {
    excluded.add(weekdayIndex((russian ?? kazakh)!));
    return " ";
  });
  rest = rest.replace(
    /(?<!\p{L})(?:не|кроме)\s+(?:(?:в|во)\s+)?выходн\p{L}*|демалыс күн\p{L}*\s+емес/gu,
    () => {
      excluded.add(0);
      excluded.add(6);
      return " ";
    },
  );

  const days = Array.from(rest.matchAll(explicitDates));
  const relativeDay = relative.filter(([pattern]) => pattern.test(rest));
  const positive = Array.from(rest.matchAll(new RegExp(`(?<!\\p{L})${weekday}(?!\\p{L})`, "gu")));
  const nextWeek = week.test(rest);
  const wantsWeekend = weekend.test(rest);
  const kinds = [days.length > 0, relativeDay.length > 0, positive.length > 0, wantsWeekend].filter(
    Boolean,
  ).length;
  if (kinds > 1 || days.length > 2 || relativeDay.length > 1 || positive.length > 1) return null;
  if (nextWeek && (days.length || relativeDay.length)) return null;

  let from = today;
  let to = addDaysToMyDocDate(today, 6);
  const dayOfWeek = bookingWeekday(today);
  if (nextWeek) {
    from = addDaysToMyDocDate(today, 8 - (dayOfWeek || 7));
    to = addDaysToMyDocDate(from, 6);
    rest = rest.replace(week, " ");
  }
  if (days.length) {
    if (
      days.length === 2 &&
      !/^\s*(?:по|до|[-–—])\s*$/u.test(
        rest.slice(days[0]!.index + days[0]![0].length, days[1]!.index),
      )
    )
      return null;
    from = readDate(days[0]![0], today);
    to = days[1] ? readDate(days[1][0], today) : from;
    rest = rest.replace(explicitDates, " ");
  } else if (relativeDay.length) {
    const [pattern, offset] = relativeDay[0]!;
    from = to = addDaysToMyDocDate(today, offset);
    rest = rest.replace(pattern, " ");
  } else if (positive.length) {
    const name = positive[0]![0];
    const target = weekdayIndex(name);
    from = to = addDaysToMyDocDate(from, (target - bookingWeekday(from) + 7) % 7);
    rest = rest.replace(name, " ");
  } else if (wantsWeekend) {
    const offset = (6 - bookingWeekday(from) + 7) % 7;
    if (!nextWeek && dayOfWeek === 0) to = today;
    else {
      from = addDaysToMyDocDate(from, offset);
      to = addDaysToMyDocDate(from, 1);
    }
    rest = rest.replace(weekend, " ");
  }

  if (
    !isMyDocDate(from) ||
    !isMyDocDate(to) ||
    from < today ||
    from > to ||
    to > addDaysToMyDocDate(today, 30)
  )
    return null;
  if (
    !Array.from({ length: 31 }, (_, index) => addDaysToMyDocDate(from, index)).some(
      (day) => day <= to && !excluded.has(bookingWeekday(day)),
    )
  )
    return null;

  return {
    from,
    to,
    rest,
    ...(excluded.size ? { excludedWeekdays: [...excluded].sort((a, b) => a - b) } : {}),
  };
}
