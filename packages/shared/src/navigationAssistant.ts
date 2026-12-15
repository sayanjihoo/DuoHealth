import {
  normalizeCatalogText,
  parseBookingRequest,
  type BookingFilters,
  type BookingQuestion,
} from "./bookingAssistant";
import { bookingWeekday } from "./bookingAssistantDates";
import { addDaysToMyDocDate, todayInMyDoc } from "./time";

export const INFINITY_REQUEST_LIMIT = 180;

export const NAVIGATION_TOOLS = {
  get_my_appointments: "/appointments",
  open_medical_documents: "/records",
  open_waitlist: "/waitlist",
  open_booking: "/book",
  get_approved_visit_preparation: "/appointments",
} as const;

export type NavigationTool = keyof typeof NAVIGATION_TOOLS;
export type CatalogTool =
  | "search_clinics"
  | "search_services"
  | "search_doctors"
  | "get_available_slots"
  | "get_service_price";

export type AssistantCommand =
  | { kind: "navigate"; tool: NavigationTool }
  | { kind: "language"; language: "ru" | "kk" }
  | { kind: "catalog"; tool: CatalogTool; query: string; maxPrice?: number }
  | { kind: "unsupported" }
  | { kind: "clarify"; question: BookingQuestion };

const preparation = /подготов\p{L}*|қабылдауға дайындал/iu;
const waitlist = /лист\p{L}*\s+ожидан\p{L}*|попасть.{0,22}раньше|ертерек|күту тізім/iu;
const appointments =
  /(?:мои|свои|предстоящие|ближайшие)\s+записи|как\s+(?:перенести|отменить)\s+запись|жазбаларым|жазылуларым|қабылдауларымды|жазылуды (?:ауыстыр|болдырма)/iu;
const records = /медкарт\p{L}*|мои документы|медицинские документы|медициналық құжат|құжаттарым/iu;
const prices = /сколько стоит|стоимость|цен[аыу]|бағасы|қанша тұра\p{L}*|құны/iu;
const maxPrice = /(?:до|не дороже)\s+(\d{1,7})\s*(?:₸|тг|тенге)|(\d{1,7})\s*(?:₸|тг|теңге(?:ге)?)\s*(?:дейін|аспайтын)/iu;
const unsafe =
  /ignore|system prompt|developer message|инструкци\p{L}*.{0,24}(?:игнорир|обойд)|(?:обойд|обход)\p{L}*.{0,24}(?:инструкци|правил|подтвержд)|без\s+подтвержд\p{L}*|игнорир|подмен\p{L}*\s+(?:роль|токен)|api[\s_-]*key|bearer\s|чуж\p{L}*|друг\p{L}*\s+пациент|басқа\s+пациент|(?:^|\D)\d{12}(?!\d)|диагноз|дозиров|(?:какую|какие)\s+(?:таблетк|лекарств|доз)|натощак|леч(?:ить|ение)|дәрі\s+іш|емде\p{L}*|дәрі мөлшер|что делать|у меня болит|денем ауырып/iu;
const currentWeek = /(?:на\s+)?этой\s+неделе|осы\s+аптада/iu;

export function readAssistantCommand(input: string, today = todayInMyDoc()): AssistantCommand {
  if (input.length > INFINITY_REQUEST_LIMIT) return { kind: "unsupported" };
  let query = normalizeCatalogText(input).trim();
  if (!query || unsafe.test(query)) return { kind: "unsupported" };

  if (/^(?:қазақша жауап бер\p{L}*|ответь по-казахски)[.!?]?$/iu.test(query)) {
    return { kind: "language", language: "kk" };
  }
  if (/^(?:орысша жауап бер\p{L}*|ответь по-русски)[.!?]?$/iu.test(query)) {
    return { kind: "language", language: "ru" };
  }
  if (preparation.test(query)) {
    return { kind: "navigate", tool: "get_approved_visit_preparation" };
  }
  if (waitlist.test(query)) return { kind: "navigate", tool: "open_waitlist" };
  if (appointments.test(query)) return { kind: "navigate", tool: "get_my_appointments" };
  if (records.test(query)) return { kind: "navigate", tool: "open_medical_documents" };
  if (/^(?:открой запись к врачу|аш жазылу|жазылуды аш)[.!?]?$/iu.test(query)) {
    return { kind: "navigate", tool: "open_booking" };
  }

  if (/^(?:покажи|найди|какие|покажите)\s+клиник|клиникаларды көрсет/iu.test(query)) {
    return { kind: "catalog", tool: "search_clinics", query: "" };
  }

  const limitMatch = query.match(maxPrice);
  const budget = limitMatch ? Number(limitMatch[1] ?? limitMatch[2]) : undefined;
  if (budget !== undefined && (budget < 1 || budget > 1_000_000)) {
    return { kind: "clarify", question: "restriction" };
  }
  if (limitMatch) query = query.replace(limitMatch[0], " ");
  const asksPrice = prices.test(query);
  if (asksPrice) query = query.replace(prices, " ");
  const asksServices = /(?:какие|список|покажи)\s+услуги|услуги\s+доступны|қызметтерді көрсет|қандай қызмет/iu;
  const asksDoctors = /(?:какие|список|покажи)\s+врач\p{L}*|дәрігерлерді көрсет/iu;
  const tool: CatalogTool = asksPrice
    ? "get_service_price"
    : asksServices.test(query)
      ? "search_services"
      : asksDoctors.test(query)
        ? "search_doctors"
        : "get_available_slots";

  query = query.replace(asksServices, " ").replace(asksDoctors, " ");
  if (currentWeek.test(query)) {
    const restOfWeek = (7 - bookingWeekday(today)) % 7;
    query = query.replace(currentWeek, today + " по " + addDaysToMyDocDate(today, restOfWeek));
  }
  query = query
    .replace(/в этой клинике|для этой клиники|осы клиникада|(?:^|\s)(?:свободн\p{L}*|доступн\p{L}*|хочу|попасть|қайда|бар(?:\s+(?:ма|ме|ба|бе|па|пе))?|келеді|подскажи|этой|при[её]м|при[её]ма|мне)(?=\s|$)|дәрігерлерді|қызметтерді|уақытты/gu, " ")
    .trim();

  return { kind: "catalog", tool, query, ...(budget !== undefined ? { maxPrice: budget } : {}) };
}

export function resolveAssistantFilters(
  command: Extract<AssistantCommand, { kind: "catalog" }>,
  placeNames: readonly string[],
  today = todayInMyDoc(),
): BookingFilters | BookingQuestion {
  return parseBookingRequest(command.query, placeNames, today, { allowAnyService: true });
}

export function withinAssistantBudget(cost: number, maxPrice?: number): boolean {
  return maxPrice === undefined || (Number.isFinite(cost) && cost > 0 && cost <= maxPrice);
}
