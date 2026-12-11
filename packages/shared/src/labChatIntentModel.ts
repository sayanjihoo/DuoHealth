import type { LabChatIntent } from "./api/assistant";

type Topic = Extract<LabChatIntent["topic"], "improve" | "causes" | "food" | "recheck" | "concern">;

// Authored synthetic training questions. Each example pairs colloquial phrasing with a topic.
const examples: Record<Topic, readonly string[]> = {
  improve: [
    "Что поможет вернуть его к нормальному уровню",
    "Хочу привести этот показатель в норму",
    "Как бы мне поправить этот результат",
    "Что поможет восстановить нормальные значения",
    "Какими способами этот показатель можно изменить",
    "Осы көрсеткішті қалай қалыпқа түсіруге болады",
    "Нәтижені қалыпты деңгейге қайтаруға не көмектеседі",
    "Нәтижені жақсартуға бола ма",
  ],
  causes: [
    "С чем связано такое отклонение",
    "Из-за чего такое бывает",
    "Отчего это значение могло измениться",
    "Мне интересно откуда берутся такие цифры",
    "Что могло повлиять на этот результат",
    "Оған не себеп болуы мүмкін",
    "Осы өзгеріс немен байланысты",
    "Нәтижеге не әсер етуі мүмкін",
  ],
  food: [
    "Что полезно есть каждый день",
    "Что добавить в своё меню",
    "От каких продуктов больше пользы",
    "Мне нужно изменить своё питание",
    "Какая еда может на это влиять",
    "Мәзірге не қосуға болады",
    "Күнделікті не жеген дұрыс",
    "Қандай азық пайдалы болуы мүмкін",
  ],
  recheck: [
    "Как подготовиться к забору крови",
    "Стоит ли заново пройти этот тест",
    "До забора крови можно завтракать",
    "Через сколько имеет смысл всё снова проверить",
    "Лучше идти на тест утром",
    "Тексеруге қалай дайындалған дұрыс",
    "Қанды тағы тексерту керек пе",
    "Таңғы ас қан нәтижесіне әсер ете ме",
  ],
  concern: [
    "С таким результатом стоит волноваться",
    "Есть ли повод для беспокойства",
    "Мне очень тревожно из-за этой цифры",
    "Это похоже на что-то серьёзное",
    "Можно ли с этим подождать",
    "Бұл уайымдайтын жағдай ма",
    "Осы нәтиже мені алаңдатып тұр",
    "Күтуге болады ма",
  ],
};

function frequencies(phrase: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const word of phrase
    .toLowerCase()
    .replaceAll("ё", "е")
    .match(/\p{L}+/gu) ?? []) {
    if (word.length < 3) continue;
    const padded = `^${word}$`;
    for (let start = 0; start <= padded.length - 3; start++) {
      const feature = padded.slice(start, start + 3);
      counts.set(feature, (counts.get(feature) ?? 0) + 1);
    }
  }
  return counts;
}

/** Fit inverse document weights once from synthetic examples. No patient input is retained. */
const training = (Object.entries(examples) as [Topic, readonly string[]][]).flatMap(
  ([topic, phrases]) => phrases.map((phrase) => ({ topic, features: frequencies(phrase) })),
);
const documentFrequency = new Map<string, number>();
for (const { features } of training) {
  for (const feature of features.keys()) {
    documentFrequency.set(feature, (documentFrequency.get(feature) ?? 0) + 1);
  }
}

function vector(features: Map<string, number>): Map<string, number> {
  const weighted = new Map<string, number>();
  let size = 0;
  for (const [feature, count] of features) {
    const docs = documentFrequency.get(feature) ?? 0;
    const value = count * (1 + Math.log((training.length + 1) / (docs + 1)));
    weighted.set(feature, value);
    size += value * value;
  }
  const norm = Math.sqrt(size) || 1;
  for (const [feature, value] of weighted) weighted.set(feature, value / norm);
  return weighted;
}

const trained = training.map(({ topic, features }) => ({ topic, weights: vector(features) }));

export function recognizeLabTopic(text: string): Topic | null {
  const input = vector(frequencies(text));
  const scores = new Map<Topic, number>();
  for (const { topic, weights } of trained) {
    let similarity = 0;
    for (const [feature, value] of input) similarity += value * (weights.get(feature) ?? 0);
    scores.set(topic, Math.max(scores.get(topic) ?? 0, similarity));
  }
  const [best, second] = [...scores].sort((left, right) => right[1] - left[1]);
  return best && best[1] >= 0.31 && best[1] - (second?.[1] ?? 0) >= 0.07 ? best[0] : null;
}
