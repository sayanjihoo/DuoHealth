import { z } from "zod";
import { normalizeCatalogText } from "./bookingAssistant";

export const InfinityIntentSchema = z.strictObject({
  tool: z.enum([
    "get_available_slots", "search_clinics", "search_services", "search_doctors",
    "get_service_price", "get_my_appointments", "open_waitlist", "open_medical_documents",
    "get_approved_visit_preparation", "open_booking",
  ]),
  specialty: z.enum(["cardiology", "therapy", "pediatrics"]).nullable(),
  day: z.enum(["today", "tomorrow"]).nullable(),
  after: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable(),
  branch: z.literal("center").nullable(),
});

export type InfinityIntent = z.infer<typeof InfinityIntentSchema>;
function intent(tool: InfinityIntent["tool"], fields: Partial<InfinityIntent> = {}): InfinityIntent {
  return { tool, specialty: null, day: null, after: null, branch: null, ...fields };
}

export const infinitySamples = {
  cardio: {
    ru: "Подбери кардиолога на завтра после 16:00 в Центре",
    kk: "Ертең Орталықта кардиологқа 16:00-ден кейін жазылайын",
    expected: intent("get_available_slots", { specialty: "cardiology", day: "tomorrow", after: "16:00", branch: "center" }),
  },
  therapy: {
    ru: "Мне нужен терапевт сегодня после 11:00",
    kk: "Бүгін сағат 11:00-ден кейін терапевт керек",
    expected: intent("get_available_slots", { specialty: "therapy", day: "today", after: "11:00" }),
  },
  pediatrics: {
    ru: "Нужен педиатр завтра после 13:00",
    kk: "Ертең сағат 13:00-ден кейін балалар дәрігері керек",
    expected: intent("get_available_slots", { specialty: "pediatrics", day: "tomorrow", after: "13:00" }),
  },
  clinics: {
    ru: "Какие клиники могу выбрать?",
    kk: "Маған клиникаларды көрсет",
    expected: intent("search_clinics"),
  },
  services: {
    ru: "Покажи услуги в этой клинике",
    kk: "Осы клиникада қандай қызмет бар?",
    expected: intent("search_services"),
  },
  doctors: {
    ru: "Покажи врачей этой клиники",
    kk: "Маған дәрігерлерді көрсет",
    expected: intent("search_doctors"),
  },
  price: {
    ru: "Подскажи, сколько стоит приём терапевта?",
    kk: "Терапевт кеңесі қанша тұрады?",
    expected: intent("get_service_price", { specialty: "therapy" }),
  },
  upcoming: {
    ru: "Где посмотреть свои записи?",
    kk: "Жазбаларымды көрсетші",
    expected: intent("get_my_appointments"),
  },
  waiting: {
    ru: "Открой мой лист ожидания",
    kk: "Менің күту тізімімді аш",
    expected: intent("open_waitlist"),
  },
  records: {
    ru: "Перейди в раздел «Мои документы»",
    kk: "Маған құжаттарымды аш",
    expected: intent("open_medical_documents"),
  },
  preparation: {
    ru: "Как подготовиться к завтрашнему приёму?",
    kk: "Қабылдауға дайындалу туралы қайдан оқимын?",
    expected: intent("get_approved_visit_preparation"),
  },
  booking: {
    ru: "Открой запись к врачу!",
    kk: "Жазылуды аш!",
    expected: intent("open_booking"),
  },
};

export const InfinitySampleRequestSchema = z.strictObject({
  sample: z.enum(Object.keys(infinitySamples) as [keyof typeof infinitySamples, ...(keyof typeof infinitySamples)[]]),
  locale: z.enum(["ru", "kk"]),
});
export type InfinitySampleRequest = z.infer<typeof InfinitySampleRequestSchema>;
export const InfinitySampleResponseSchema = z.strictObject({
  mode: z.enum(["model", "local"]),
  intent: InfinityIntentSchema,
});

export function isExpectedInfinityIntent(actual: InfinityIntent, expected: InfinityIntent): boolean {
  return actual.tool === expected.tool && actual.specialty === expected.specialty &&
    actual.day === expected.day && actual.after === expected.after && actual.branch === expected.branch;
}

export function matchInfinitySample(input: string): InfinitySampleRequest | undefined {
  const cleaned = normalizeCatalogText(input).trim().replace(/[.!?]+$/u, "");
  for (const sample of InfinitySampleRequestSchema.shape.sample.options) {
    for (const locale of InfinitySampleRequestSchema.shape.locale.options) {
      if (cleaned === normalizeCatalogText(infinitySamples[sample][locale]).replace(/[.!?]+$/u, "")) {
        return { sample, locale };
      }
    }
  }
  return undefined;
}
