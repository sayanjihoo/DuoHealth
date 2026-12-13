import { z } from "zod";
import { InfinityIntentSchema, infinitySamples, type InfinityIntent, type InfinitySampleRequest } from "@mydoc/shared";

export const InfinityChoiceSchema = z.strictObject({ choice: z.enum(["A", "B"]) });

const labels: Record<InfinityIntent["tool"], [string, string]> = {
  get_available_slots: ["найти свободное время", "бос уақыт табу"],
  search_clinics: ["показать клиники", "клиникаларды көрсету"],
  search_services: ["показать услуги", "қызметтерді көрсету"],
  search_doctors: ["показать врачей", "дәрігерлерді көрсету"],
  get_service_price: ["узнать цену приёма", "қабылдау бағасын білу"],
  get_my_appointments: ["показать мои записи", "жазбаларымды көрсету"],
  open_waitlist: ["открыть лист ожидания", "күту тізімін ашу"],
  open_medical_documents: ["открыть мои медицинские документы", "медициналық құжаттарымды ашу"],
  get_approved_visit_preparation: ["узнать подготовку к приёму", "қабылдауға дайындалу"],
  open_booking: ["открыть форму записи", "жазылу формасын ашу"],
};

function describe(intent: InfinityIntent, kk: boolean): string {
  const specialty = { cardiology: "кардиолог", therapy: "терапевт", pediatrics: "педиатр" };
  return [
    labels[intent.tool][kk ? 1 : 0],
    intent.specialty && specialty[intent.specialty],
    intent.day && (intent.day === "today" ? (kk ? "бүгін" : "сегодня") : (kk ? "ертең" : "завтра")),
    intent.after && (kk ? intent.after + "-ден кейін" : "после " + intent.after),
    intent.branch && (kk ? "Орталық" : "Центр"),
  ].filter(Boolean).join(", ");
}

const navigationAlternatives: Partial<Record<InfinityIntent["tool"], InfinityIntent["tool"]>> = {
  search_clinics: "search_doctors",
  search_services: "open_medical_documents",
  search_doctors: "search_services",
  get_service_price: "get_available_slots",
  get_my_appointments: "search_clinics",
  open_waitlist: "open_medical_documents",
  open_medical_documents: "search_services",
  get_approved_visit_preparation: "open_waitlist",
  open_booking: "open_medical_documents",
};

export function infinityChoice(request: InfinitySampleRequest) {
  const example = infinitySamples[request.sample];
  const expected = example.expected;
  const alternative = InfinityIntentSchema.parse(expected.tool === "get_available_slots"
    ? { ...expected, specialty: expected.specialty === "cardiology" ? "pediatrics" : "cardiology" }
    : { ...expected, tool: navigationAlternatives[expected.tool] });
  const flip = (Object.keys(infinitySamples).indexOf(request.sample) + Number(request.locale === "kk")) % 2;
  const A = flip ? alternative : expected;
  const B = flip ? expected : alternative;
  return {
    expected,
    choices: { A, B },
    expectedChoice: flip ? "B" as const : "A" as const,
    prompt: [
      'Query: ' + example[request.locale],
      'A: ' + describe(A, request.locale === "kk"),
      'B: ' + describe(B, request.locale === "kk"),
    ].join("\n"),
  };
}
