import { normalizeHHMM } from "./time";

export type BookingHours = {
  after?: string;
  before?: string;
  afterExclusive?: boolean;
  beforeExclusive?: boolean;
};

const clock = /(?<!\d)\d{1,2}:\d{2}(?!\d)/g;
const period = /утр\p{L}*|таңертең|таңғы|днем|күндіз|вечер\p{L}*|кешк\p{L}*|ночью|түнде/gu;
const words: Record<string, number> = {
  час: 1,
  часа: 1,
  два: 2,
  двух: 2,
  три: 3,
  трех: 3,
  четыре: 4,
  четырех: 4,
  пять: 5,
  пяти: 5,
  шесть: 6,
  шести: 6,
  семь: 7,
  семи: 7,
  восемь: 8,
  восьми: 8,
  девять: 9,
  девяти: 9,
  десять: 10,
  десяти: 10,
  одиннадцать: 11,
  одиннадцати: 11,
  двенадцать: 12,
  двенадцати: 12,
};
export const isSpelledBookingHour = (word: string) => Object.hasOwn(words, word);
const wordHour = new RegExp(
  `((?<!\\p{L})(?:не раньше|не позже|после|до|в|к)\\s+)(${Object.keys(words).join("|")}|\\d{1,2})(?![:.\\d\\p{L}])(?:\\s+(?:час\\p{L}*\\s+)?(утра|вечера|дня|ночи))?`,
  "gu",
);

function hourBounds(before: string, suffix: string, time: string): BookingHours {
  if (/не\s+(?:позже|позднее)\s*$/u.test(before)) return { before: time };
  if (/не\s+раньше\s*$/u.test(before)) return { after: time };
  if (/(?<!\p{L})до\s*$/u.test(before) || /^(?:\s*-?(?:ге|ға|ке|қа))?\s*дейін/u.test(suffix)) {
    return { before: time, beforeExclusive: true };
  }
  if (
    /(?<!\p{L})после\s*$/u.test(before) ||
    /^(?:\s*-?(?:ден|дан|тен|тан|нен|нан))?\s*кейін/u.test(suffix)
  ) {
    return { after: time, afterExclusive: true };
  }
  return { after: time, before: time };
}

export function parseBookingHours(text: string): (BookingHours & { rest: string }) | null {
  if (/после\s+работы|жұмыстан\s+кейін/u.test(text)) return null;
  let ambiguous = false;
  const replaced = text.replace(wordHour, (match, prefix: string, hour: string, part?: string) => {
    const number = words[hour] ?? Number(hour);
    if (!part && number <= 12) {
      ambiguous = true;
      return match;
    }
    const pm = part === "вечера" || part === "дня";
    const adjusted = pm && number < 12 ? number + 12 : number;
    return `${prefix}${String(adjusted).padStart(2, "0")}:00`;
  });
  if (ambiguous) return null;
  const times = Array.from(replaced.matchAll(clock));
  const parts = replaced.match(period) ?? [];
  if (times.length > 2 || parts.length > 1) return null;
  if (!times.length) {
    if (/\d:|:\d|пол(?:седьмого|шестого)|(?:после|до|сағат)\s*\d/u.test(replaced)) return null;
    if (!parts.length) return { rest: replaced };
    const key = parts[0]!;
    const rest = replaced.replace(period, " ");
    if (/^утр|^таң/u.test(key)) return { before: "12:00", beforeExclusive: true, rest };
    if (/днем|күндіз/u.test(key))
      return { after: "12:00", before: "17:00", beforeExclusive: true, rest };
    if (/^вечер|^кеш/u.test(key)) return { after: "17:00", rest };
    return null;
  }
  try {
    const first = times[0]!;
    const start = normalizeHHMM(first[0]);
    const prefix = replaced.slice(0, first.index);
    const suffix = replaced.slice(first.index + first[0].length);
    let hours = hourBounds(prefix, suffix, start);
    if (times.length === 2) {
      const second = times[1]!;
      const end = normalizeHHMM(second[0]);
      const connector = replaced.slice(first.index + first[0].length, second.index).trim();
      const rangeConnector = /^(?:до|по|[-–—]|(?:-?(?:ден|дан|тен|тан)\s*)?бастап)$/u;
      if (!rangeConnector.test(connector) && !(connector === "и" && /между\s*$/u.test(prefix)))
        return null;
      hours = { after: start, before: end };
    }
    if (hours.after === "24:00" || (hours.after && hours.before && hours.after > hours.before))
      return null;
    // A stated time of day and a 24-hour clock must agree.
    const part = parts[0];
    const limit = (hour: string) =>
      part &&
      ((/^утр|^таң/u.test(part) && hour >= "12:00") ||
        (/днем|күндіз/u.test(part) && (hour < "12:00" || hour >= "17:00")) ||
        (/^вечер|^кеш/u.test(part) && hour < "17:00") ||
        /ночью|түнде/u.test(part));
    if (limit(start) || (hours.before && limit(hours.before))) return null;
    const rest = replaced
      .replace(/(?<!\p{L})не\s+(?:раньше|позже|позднее)\s+(?=\d)/gu, " ")
      .replace(
        /(?<!\d)\d{1,2}:\d{2}(?!\d)(?:-(?:ден|дан|тен|тан|нен|нан|де|да|те|та|ге|ға|ке|қа))?/gu,
        " ",
      )
      .replace(period, " ");
    return { ...hours, rest };
  } catch {
    return null;
  }
}
