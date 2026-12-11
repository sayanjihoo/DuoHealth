import { describe, expect, it } from "vitest";
import { demoBloodCount } from "./demoLabExamples";
import { groundLabChat, parseLabChat } from "./labChat";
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
});
