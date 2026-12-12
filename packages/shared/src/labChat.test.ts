import { describe, expect, it } from "vitest";
import { demoBloodCount } from "./demoLabExamples";
import { groundLabChat, parseLabChat } from "./labChat";
import { recognizeLabTopic } from "./labChatIntentModel";
import type { LabChatIntent } from "./api/assistant";

describe("local lab chat understanding", () => {
  const samples: [string, Partial<LabChatIntent>][] = [
    ["Что у меня ниже интервала?", { topic: "results", filter: "below" }],
    ["А что ПОВЫШЕНО?", { topic: "results", filter: "above" }],
    ["Какие показатели в норме?", { topic: "results", filter: "within" }],
    ["Это доказывает нехватку железа?", { topic: "iron-cause" }],
    ["А ферритин есть?", { topic: "presence", marker: "ferritin" }],
    ["Что спросить у врача по нему?", { topic: "visit" }],
    ["А этот показатель?", { topic: "explain", marker: null }],
    ["Какую дозировку железа принимать?", { topic: "clinical" }],
    ["Можно пить железо?", { topic: "clinical" }],
    ["Почему сравнение недоступно?", { topic: "compare", detail: true }],
    ["Бланктегі қай көрсеткіш аралықтан төмен?", { topic: "results", filter: "below" }],
    ["Бұл темір тапшылығын дәлелдей ме?", { topic: "iron-cause" }],
    ["Осы бланкіде ферритин бар ма?", { topic: "presence", marker: "ferritin" }],
    ["Осы туралы дәрігерден не сұраймын?", { topic: "visit" }],
    ["Дәріні қанша ішу керек?", { topic: "clinical" }],
    [
      "Лейкоцит деген не, расскажи толығырақ",
      { topic: "explain", marker: "leukocytes", detail: true },
    ],
    ["Какой сегодня курс валют?", { topic: "clarify" }],
    ["как повысить", { topic: "improve", filter: "below" }],
    ["как повышать", { topic: "improve", filter: "below" }],
    ["А можно снизить сывороточное железо?", { topic: "improve", filter: "above", marker: "iron" }],
    [
      "Гемоглобинді көтеру үшін не істеймін?",
      { topic: "improve", filter: "below", marker: "hemoglobin" },
    ],
    ["Что кушать, чтобы повысить гемоглобин?", { topic: "food", marker: "hemoglobin" }],
    ["А что есть?", { topic: "food" }],
    ["Что есть в моём бланке?", { topic: "results" }],
    ["Почему гемоглобин такой?", { topic: "causes", marker: "hemoglobin" }],
    ["Почему показатель ниже интервала?", { topic: "causes", filter: "below" }],
    ["Срочно ли что-то делать?", { topic: "concern" }],
    ["Как пересдать кровь?", { topic: "recheck" }],
    ["Таңертең тамақ ішсем нәтиже өзгере ме?", { topic: "recheck" }],
    ["Темір ішсем бола ма?", { topic: "clinical" }],
    ["Қандай жағдайлар осы нәтижеге ықпал етеді?", { topic: "causes" }],
    ["Какие витамины нужны, чтобы повысить гемоглобин?", { topic: "clinical" }],
    ["Кофе перед анализом можно?", { topic: "recheck", cues: ["coffee"] }],
    ["Спорт перед сдачей крови влияет?", { topic: "recheck", cues: ["exercise"] }],
    ["Чем гемоглобин отличается от предыдущего анализа?", { topic: "compare", cues: ["trend"] }],
    ["С дәрумені темірге көмектесе ме?", { topic: "food", cues: ["vitamin-c"] }],
  ];

  it.each(samples)("understands %s", (phrase, expected) => {
    expect(parseLabChat(phrase)).toMatchObject(expected);
  });

  it("retains the selected marker across a follow-up and resets with a different example", () => {
    const history = [parseLabChat("Что ниже интервала?")];
    const facts = [
      { ...demoBloodCount[0], status: "below" as const },
      { ...demoBloodCount[1], status: "within" as const },
    ];
    const first = groundLabChat(
      { example: "blood-count", locale: "ru", current: history[0]!, history: [] },
      facts,
    );
    expect(first.intent.marker).toBe("hemoglobin");
    const current = parseLabChat("Что спросить у врача по нему?");
    expect(
      groundLabChat(
        { example: "blood-count", locale: "ru", current, history: [first.intent] },
        facts,
      ),
    ).toMatchObject({ intent: { marker: "hemoglobin" }, rows: [{ marker: "hemoglobin" }] });
    expect(
      groundLabChat({ example: "iron-panel", locale: "ru", current, history: [] }, []),
    ).toMatchObject({ intent: { marker: null }, rows: [] });
  });

  it("infers the sole low marker in 'как повышать' and leaves ambiguous or unsupported directions open", () => {
    const facts = [
      { ...demoBloodCount[0], status: "below" as const },
      { ...demoBloodCount[1], status: "within" as const },
    ];
    const request = {
      example: "blood-count",
      locale: "ru",
      current: parseLabChat("как повышать"),
      history: [],
    } as const;
    expect(groundLabChat({ ...request, history: [] }, facts)).toMatchObject({
      intent: { marker: "hemoglobin", topic: "improve" },
      rows: [{ marker: "hemoglobin", value: 112 }],
    });
    expect(
      groundLabChat({ ...request, history: [] }, [facts[0]!, { ...facts[1]!, status: "below" }]),
    ).toMatchObject({
      intent: { marker: null },
      rows: [{ marker: "hemoglobin" }, { marker: "leukocytes" }],
    });
    expect(
      groundLabChat({ ...request, history: [], current: parseLabChat("как понизить") }, facts),
    ).toMatchObject({
      intent: { marker: null },
      rows: [],
    });
  });

  it("resolves short preparation follow-ups on the same example and leaves an ambiguous one open", () => {
    const base = { example: "blood-count", locale: "ru" } as const;
    const first = parseLabChat("Кофе ішіп қойсам, повлияет на анализ?");
    const required = groundLabChat(
      { ...base, history: [first], current: parseLabChat("А это обязательно?") },
      [],
    );
    expect(required).toMatchObject({
      focus: "coffee",
      intent: { topic: "recheck", followUp: "requirement" },
    });
    const after = groundLabChat(
      { ...base, history: [first, required.intent], current: parseLabChat("А если я уже выпил?") },
      [],
    );
    expect(after).toMatchObject({
      focus: "coffee",
      intent: { topic: "recheck", followUp: "consumed" },
    });
    expect(
      groundLabChat({ ...base, history: [], current: parseLabChat("Бұл міндетті ме?") }, []).intent
        .topic,
    ).toBe("clarify");
    expect(parseLabChat("А что из этого спросить у врача?").topic).toBe("visit");
    expect(parseLabChat("А если уже выпил 40 мг железа?").topic).toBe("clinical");
  });
});

describe("learned topics on questions held out from the examples", () => {
  it.each([
    ["Есть причина для беспокойства?", "concern"],
    ["Можно волноваться из-за такой цифры?", "concern"],
    ["Могу добавить что-то в меню?", "food"],
    ["Не жеген дұрыс?", "food"],
    ["Я позавтракал перед забором", "recheck"],
    ["Тексеруге барсам дайындық керек пе", "recheck"],
    ["С чем это может быть связано?", "causes"],
    ["Көрсеткіш өзгеруі немен байланысты болуы мүмкін", "causes"],
    ["Хочу вернуть показатель к обычному уровню", "improve"],
    ["Қалай қалыпты деңгейге қайтаруға болады", "improve"],
    ["Кто президент Франции?", null],
    ["Покажи прогноз погоды завтра", null],
  ])("recognizes %s", (phrase, expected) => {
    expect(recognizeLabTopic(phrase)).toBe(expected);
  });
});
