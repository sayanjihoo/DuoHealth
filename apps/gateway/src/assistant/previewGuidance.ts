import { z } from "zod";
import type { LabChatRequest, LabChatResponse } from "@mydoc/shared";
import { exampleCompletion, type AssistantModelConfig } from "./model";

const plan = z.strictObject({
  choice: z.enum(["A", "B"]),
  question: z.string().trim().min(10).max(125),
});

const prompts = {
  lab: [
    "Что уточнить в лаборатории перед сдачей анализа?",
    "Талдау алдында зертханадан нені нақтылау керек?",
  ],
  conditions: [
    "Как рассказать об условиях сдачи анализа?",
    "Талдауды тапсыру жағдайлары туралы қалай айтуға болады?",
  ],
  repeat: ["Когда стоит обсудить повторный анализ?", "Қайталама талдауды қашан талқылаған дұрыс?"],
  nutrition: [
    "Какие вопросы о питании стоит обсудить с врачом?",
    "Тамақтану туралы қандай сұрақтарды дәрігермен талқылаған дұрыс?",
  ],
  iron: [
    "Какие анализы помогут врачу оценить запасы железа?",
    "Темір қорын бағалау үшін дәрігерге қандай талдаулар қажет?",
  ],
  past: [
    "Какие прошлые результаты стоит взять на приём?",
    "Қабылдауға қандай алдыңғы нәтижелерді апарған дұрыс?",
  ],
  others: [
    "Какие другие показатели стоит обсудить вместе с этим?",
    "Осы көрсеткішпен бірге тағы қай нәтижелерді талқылаған дұрыс?",
  ],
  units: [
    "В каких единицах нужно сравнивать показатели?",
    "Көрсеткіштерді қандай өлшем бірліктерімен салыстыру керек?",
  ],
  concern: [
    "Что рассказать врачу о своём самочувствии?",
    "Өзімді қалай сезінетінім туралы дәрігерге не айтамын?",
  ],
  appointment: [
    "Когда стоит показать этот бланк врачу?",
    "Бұл бланкті дәрігерге қашан көрсету керек?",
  ],
} as const;

type PromptId = keyof typeof prompts;

const instructions = {
  ru: "Составь один новый короткий вопрос врачу или лаборатории по теме учебного анализа. Выбери тему A или B. Пиши по-русски. Вопрос начинается с Что, Как, Какие или Когда. Без чисел, диагнозов и лечения. Верни JSON: choice и question.",
  kk: "A немесе B тақырыбын таңда. Дәрігерге қазақша бір қысқа сұрақ жаз. Тақырыпты сұраққа айналдыр. Мысал: Қандай қосымша нәтижелерді дәрігерге көрсету керек? Сандар, диагноз және ем болмасын. JSON өрістері: choice және question.",
};

const themes: Record<PromptId, readonly [string, string]> = {
  lab: ["подготовка к сдаче анализа", "талдауды тапсыруға дайындық"],
  conditions: ["условия сдачи анализа", "талдауды тапсыру жағдайлары"],
  repeat: ["повторный анализ", "қайталама талдау"],
  nutrition: ["вопросы о питании", "тамақтану туралы сұрақтар"],
  iron: ["оценка запасов железа", "темір қорын бағалау"],
  past: ["прошлые результаты для приёма", "қабылдауға алдыңғы нәтижелер"],
  others: ["другие показатели бланка", "бланктегі басқа көрсеткіштер"],
  units: ["единицы измерения", "өлшем бірліктері"],
  concern: ["самочувствие на приёме", "қабылдаудағы көңіл күй"],
  appointment: ["обсуждение бланка с врачом", "дәрігермен бланкті талқылау"],
};

const hints: Partial<Record<NonNullable<LabChatResponse["focus"]>, readonly [string, string]>> = {
  coffee: ["кофе перед анализом", "талдау алдында кофе"],
  exercise: ["физическая нагрузка", "дене жаттығуы"],
  fasting: ["еда перед анализом", "талдау алдындағы тамақ"],
  "vitamin-c": ["питание и витамин С", "тамақтану және С дәрумені"],
  trend: ["сравнение с прошлыми результатами", "алдыңғы нәтижелермен салыстыру"],
};

function options(reply: LabChatResponse): [PromptId, PromptId] {
  switch (reply.intent.topic) {
    case "recheck":
      return reply.focus === "coffee" || reply.focus === "exercise" || reply.focus === "fasting"
        ? ["lab", "conditions"]
        : ["lab", "repeat"];
    case "food":
      return ["nutrition", "iron"];
    case "iron-cause":
      return ["iron", "others"];
    case "improve":
      return reply.intent.marker === "hemoglobin" ||
        reply.intent.marker === "iron" ||
        reply.intent.marker === "ferritin"
        ? ["iron", "repeat"]
        : ["others", "repeat"];
    case "concern":
      return ["concern", "appointment"];
    case "compare":
      return reply.focus === "trend" ? ["past", "units"] : ["units", "past"];
    default:
      return ["past", "others"];
  }
}

const questionWords = {
  ru: new Set(
    "что какие какой какое как когда где почему можно ли стоит нужно уточнить спросить узнать сравнить оценить обсудить проверить посмотреть понять повторить показать взять подготовить подготовиться рассказать сообщить сопоставить учитывать учесть перед после для из у с на к в о по об этом эти этот свои прошлые предыдущие другие дополнительные новые результаты результат анализы анализа анализ анализом анализу бланк показатели показатель данные единицы измерения интервалы интервал запасы запасов железа питание лаборатории лабораторию врач врача врачу врачом приёме приём приёма прием приеме приема консультации вопросы вопрос условия сдачи сдаче повторный моего кофе воду нагрузке тренировке методы могут быть использованы оценки следует соблюдать проведением должны соблюдены".split(
      " ",
    ),
  ),
  kk: new Set(
    "қандай қалай қашан қай нені не кімге қайда болады керек қажет дұрыс пе ме ма талдауды талдау талдаулар талдауларды нәтижелер нәтижені нәтижелерді көрсеткіш көрсеткішті көрсеткіштер көрсеткіштерді өлшем бірліктері бланк бланкті қабылдауға қабылдауда сұрақ сұрақтарды туралы өзімді дәрігер дәрігерге дәрігермен дәрігерден зертхана зертханадан зертханада тексеру тексеруге қайта талқылау талқылаған талқылауға айтуға айту нақтылау нақтылаған сұрау сұрауға сұраған көрсету көрсетуге апарған апару салыстыру салыстырған алдында алдыңғы бұрынғы басқа қосымша бірге үшін осы бұл немесе және темір қорын қорына тамақтану шарттарын жағдайын жағдайлары дайындалу дайындалған кофе су жаттығу жаттығудан кейін".split(
      " ",
    ),
  ),
};

function safeQuestion(question: string, locale: LabChatRequest["locale"]): boolean {
  if (!/^[\p{Script=Cyrillic} ,]+\?$/u.test(question)) return false;
  const first = question.toLowerCase().split(" ")[0]!;
  const questionOpeners =
    locale === "ru"
      ? /^(что|какие|какой|какое|как|когда|где|можно|стоит|нужно)$/u
      : /^(қандай|қалай|қашан|қай|нені|не|қайда|кімге)$/u;
  if (!questionOpeners.test(first)) return false;
  return question
    .toLowerCase()
    .slice(0, -1)
    .split(/[ ,]+/u)
    .every((word) => questionWords[locale].has(word));
}

export async function previewGuidance(
  request: LabChatRequest,
  facts: LabChatResponse,
  model: AssistantModelConfig,
): Promise<LabChatResponse> {
  const [first, second] = options(facts);
  const at = request.locale === "kk" ? 1 : 0;
  const choices = { A: prompts[first][at], B: prompts[second][at] };
  const result = await exampleCompletion(model, plan, instructions[request.locale], {
    A: themes[first][at],
    B: themes[second][at],
    hint: facts.focus ? hints[facts.focus]?.[at] : undefined,
  });
  if (!result) return { ...facts, provider: "fallback" };
  const question =
    result.question &&
    safeQuestion(result.question, request.locale) &&
    !Object.values(choices).some((choice) => choice === result.question)
      ? result.question
      : undefined;
  return {
    ...facts,
    mode: "model",
    provider: "used",
    guidance: question ?? choices[result.choice],
    guidanceSource: question ? "generated" : "selected",
  };
}
