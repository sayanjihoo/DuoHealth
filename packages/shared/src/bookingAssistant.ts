import { addDaysToMyDocDate, isMyDocDate, normalizeHHMM, todayInMyDoc } from "./time";

export type BookingFilters = {
  serviceTerms: string[];
  from: string;
  to: string;
  after?: string;
  before?: string;
};

export function normalizeCatalogText(text: string): string {
  return text.normalize("NFC").toLowerCase().replaceAll("ё", "е");
}

const aliases: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(кардиолог|жүрек)/u, "кардиолог"],
  [/^(терапевт)/u, "терапевт"],
  [/^(педиатр|балалар)/u, "педиатр"],
  [/^(невролог|невропатолог)/u, "невролог"],
  [/^(эндокринолог)/u, "эндокринолог"],
  [/^(узи|удз|ультрадыбыс)/u, "узи"],
  [/^(экг|экгс)/u, "экг"],
];
const commonWords =
  /^(нуж|хочу|мне|найд|подбер|пожал|запис|консультац|врач|услуг|керек|ізде|жазыл|дәрігер|кеңес|филиал|клиник|болсын|лучше|предпочт|на|к|в|во|с|по|до|от|после|или|и|сағат|кейін|дейін|бүгін|ертең|таң|кеш|күн|нақты|жақын|ең|апта|сегодня|завтра|послезавтра|вечер|утр|ближайш|дн|недел|семь|жеті)$/u;
const commonPrefixes =
  /^(нуж|найд|подбер|пожал|запис|консультац|филиал|клиник|предпочт|ближайш|недел|вечер|утр|запис|жазыл|кеңес|сағат|дәрігер)/u;
const isoDates = /\b\d{4}-\d{2}-\d{2}\b/g;

export function parseBookingRequest(
  query: string,
  placeNames: readonly string[],
  today = todayInMyDoc(),
): BookingFilters | "date" | "time" {
  let text = normalizeCatalogText(query);
  const dates = text.match(isoDates) ?? [];
  let from = today;
  let to = addDaysToMyDocDate(today, 6);
  if (dates.length) {
    if (dates.length > 2 || dates.some((day) => !isMyDocDate(day))) return "date";
    from = dates[0]!;
    to = dates[1] ?? from;
  } else if (/послезавтра|бүрсігүні/u.test(text)) {
    from = to = addDaysToMyDocDate(today, 2);
  } else if (/завтра|ертең/u.test(text)) {
    from = to = addDaysToMyDocDate(today, 1);
  } else if (/сегодня|бүгін/u.test(text)) {
    to = today;
  } else if (/(следующ\p{L}* недел|келесі апта)/u.test(text)) {
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
    from = addDaysToMyDocDate(today, 8 - weekday);
    to = addDaysToMyDocDate(from, 6);
  } else if (
    /\d{1,2}[./]\d{1,2}(?!\d)|понедельник|вторник|сред[ау]|четверг|пятниц|суббот|воскресень|дүйсенбі|сейсенбі|сәрсенбі|бейсенбі|жұма|сенбі|жексенбі/u.test(
      text,
    )
  ) {
    return "date";
  }
  if (from < today || from > to || to > addDaysToMyDocDate(today, 30)) return "date";

  const times = Array.from(text.matchAll(/(?<!\d)\d{1,2}:\d{2}(?!\d)/g));
  let after: string | undefined;
  let before: string | undefined;
  if (times.length) {
    try {
      if (times.length > 2) return "time";
      const first = normalizeHHMM(times[0]![0]);
      if (times.length === 2) {
        after = first;
        before = normalizeHHMM(times[1]![0]);
      } else if (
        /(?:^|\s)до\s*$|^\s*(?:-?ге|-?ға)?\s*дейін/u.test(text.slice(0, times[0]!.index)) ||
        /^\s*(?:-?ге|-?ға)?\s*дейін/u.test(text.slice(times[0]!.index + times[0]![0].length))
      ) {
        before = first;
      } else {
        after = first;
        const tail = text.slice(times[0]!.index + times[0]![0].length);
        if (
          /(?:^|\s)в\s*$|(?:^|\s)к\s*$/u.test(text.slice(0, times[0]!.index)) ||
          /^(?:-де|-да|-те|-та)(?!\p{L})/u.test(tail)
        )
          before = first;
      }
      if (after === "24:00" || (after && before && after > before)) return "time";
    } catch {
      return "time";
    }
  } else if (/\d:|:\d|\b(?:после|до)\s*\d/u.test(text) || /(?:после|до)\s*\d/u.test(text)) {
    return "time";
  } else if (/вечер|кешк[іе]/u.test(text)) {
    after = "17:00";
  } else if (/утр|таңертең|таңғы/u.test(text)) {
    before = "11:59";
  }

  for (const place of [...placeNames].sort((a, b) => b.length - a.length)) {
    if (place) text = text.replaceAll(normalizeCatalogText(place), " ");
  }
  text = text.replace(isoDates, "").replace(/\d{1,2}:\d{2}/g, "");
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms = words
    .filter(
      (word) =>
        word.length > 1 &&
        !commonWords.test(word) &&
        !commonPrefixes.test(word) &&
        !/^(следующ|келесі|бүрсігүні|таңғы|таңертең|кешкі|жақын|алдағы|күнде|ден|тен|кейін|дейін)/u.test(
          word,
        ),
    )
    .map((word) => aliases.find(([pattern]) => pattern.test(word))?.[1] ?? word);
  return {
    serviceTerms: [...new Set(terms)],
    from,
    to,
    ...(after ? { after } : {}),
    ...(before ? { before } : {}),
  };
}

export function filterAssistantStarts(
  response: { date: string; times: { time: string }[] },
  filters: BookingFilters,
): { day: string; time: string }[] {
  if (response.date < filters.from || response.date > filters.to) return [];
  return response.times
    .filter(
      ({ time }) =>
        (!filters.after || time >= filters.after) && (!filters.before || time <= filters.before),
    )
    .map(({ time }) => ({ day: response.date, time }));
}
