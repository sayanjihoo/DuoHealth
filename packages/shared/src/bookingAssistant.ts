import { bookingWeekday, parseBookingDates, type BookingDates } from "./bookingAssistantDates";
import {
  isSpelledBookingHour,
  parseBookingHours,
  type BookingHours,
} from "./bookingAssistantTimes";
import { addDaysToMyDocDate, isMyDocDate, todayInMyDoc } from "./time";

export type BookingFilters = BookingDates & BookingHours & { serviceTerms: string[] };
export type BookingQuestion = "date" | "time" | "service" | "restriction";

export function normalizeCatalogText(text: string): string {
  return text.normalize("NFC").toLowerCase().replaceAll("ё", "е");
}

const aliases: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(кардиолог|кардиолг|кардеолог|жүрек)/u, "кардиолог"],
  [/^(терапевт|теропевт|терпевт)/u, "терапевт"],
  [/^(педиатр|педятр)/u, "педиатр"],
  [/^(невролог|невропатолог)/u, "невролог"],
  [/^(эндокринолог)/u, "эндокринолог"],
  [/^(офтальмолог|окулист)/u, "офтальмолог"],
  [/^(узи|удз|ультрадыбыс)/u, "узи"],
  [/^(экг|экгс)/u, "экг"],
];
const stopWords =
  /^(?:мне|к|в|во|на|с|по|до|от|после|или|и|тек|енді|ғана|кейін|дейін|дней|дня|день|жеті|семь|күн|күнде|күні|алдағы|сағат|жұмыс|работы|ден|тен|де|да|та|те|дан|тан|орталығында|поиск|только|ровно|между|бастап|который)$/u;
const filler =
  /^(нуж|хоч|найд|подбер|пожал|запис|консультац|врач|услуг|керек|ізде|жазыл|дәрігер|кеңес|филиал|клиник|болсын|лучше|предпочт|ближайш|жақын)/u;

function serviceTerms(text: string): string[] {
  const normalized = text
    .replace(/балалар\s+дәрігер\p{L}*/gu, "педиатр")
    .replace(/қан\s+талдау\p{L}*/gu, "анализ крови");
  const words = normalized.match(/[\p{L}]+/gu) ?? [];
  return [
    ...new Set(
      words
        .filter(
          (word) =>
            word.length > 1 &&
            !stopWords.test(word) &&
            !filler.test(word) &&
            !isSpelledBookingHour(word),
        )
        .map(
          (word) =>
            aliases.find(([pattern]) => pattern.test(word))?.[1] ??
            (/^анализ/u.test(word) ? "анализ" : word),
        ),
    ),
  ];
}

export function parseBookingRequest(
  query: string,
  placeNames: readonly string[],
  today = todayInMyDoc(),
  { allowAnyService = false }: { allowAnyService?: boolean } = {},
): BookingFilters | BookingQuestion {
  let text = normalizeCatalogText(query);
  for (const place of [...placeNames].sort((a, b) => b.length - a.length)) {
    if (!place) continue;
    const escaped = normalizeCatalogText(place).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, "gu"), " \uE000 ");
  }
  text = text
    .replace(/\uE000[\s,]*(?:или|немесе)[\s,]*(?:(?:в|во)\s+)?\uE000/gu, " ")
    .replaceAll("\uE000", " ");
  const dates = parseBookingDates(text, today);
  const hours = parseBookingHours(dates?.rest ?? text);
  const terms = serviceTerms(hours?.rest ?? dates?.rest ?? text);
  if (!terms.length && !allowAnyService) return "service";
  if (!dates) return "date";
  if (!hours) return "time";
  // Treat unsupported exclusions as a clarification, never as positive catalog matches.
  if (/(?<!\p{L})(?:не|кроме|без|емес|басқа)(?!\p{L})/u.test(hours.rest)) return "restriction";
  if (/(?<!\p{L})(?:или|немесе|не болмаса)(?!\p{L})/u.test(hours.rest)) return "service";
  const { rest: _dateText, ...dateFilters } = dates;
  const { rest: _hourText, ...hourFilters } = hours;
  return { ...dateFilters, ...hourFilters, serviceTerms: terms };
}

export function bookingDateAllowed(day: string, filters: BookingDates): boolean {
  return (
    isMyDocDate(day) &&
    day >= filters.from &&
    day <= filters.to &&
    !filters.excludedWeekdays?.includes(bookingWeekday(day))
  );
}

/** The existing waitlist accepts one date range. Stop before the first excluded day. */
export function assistantWaitingRange(filters: BookingDates): { from: string; to: string } | null {
  let from: string | null = null;
  let to: string | null = null;
  for (let day = filters.from; day <= filters.to; day = addDaysToMyDocDate(day, 1)) {
    if (!bookingDateAllowed(day, filters)) {
      if (from) break;
    } else {
      from ??= day;
      to = day;
    }
  }
  return from && to ? { from, to } : null;
}

export function filterAssistantStarts(
  response: { date: string; times: { time: string }[] },
  filters: BookingFilters,
): { day: string; time: string }[] {
  if (!bookingDateAllowed(response.date, filters)) return [];
  return response.times
    .filter(({ time }) => bookingTimeAllowed(time, filters))
    .map(({ time }) => ({ day: response.date, time }));
}

export function bookingTimeAllowed(time: string, filters: Partial<BookingHours>): boolean {
  return (
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) &&
    (!filters.after ||
      time > filters.after ||
      (!filters.afterExclusive && time === filters.after)) &&
    (!filters.before ||
      time < filters.before ||
      (!filters.beforeExclusive && time === filters.before))
  );
}
