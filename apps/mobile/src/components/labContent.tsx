import { useTranslation } from "react-i18next";
import type { LabChatResponse, LabComparisonReason, LabFact } from "@mydoc/shared";
import { N_, tr } from "@/i18n/tr";
import { AppText } from "./AppText";
import { Card, StatusChip } from "./Pieces";

export const EXAMPLES = {
  "blood-count": N_("Общий анализ крови"),
  "iron-panel": N_("Показатели обмена железа"),
  "unit-check": N_("Пример с разными единицами"),
};
export const MARKERS = {
  hemoglobin: {
    name: N_("Гемоглобин"),
    short: N_("Белок эритроцитов, который переносит кислород."),
    context: N_(
      "Гемоглобин переносит кислород. Врач оценивает этот показатель вместе с другими данными общего анализа крови.",
    ),
  },
  leukocytes: {
    name: N_("Лейкоциты"),
    short: N_("Клетки крови, которые участвуют в иммунной защите."),
    context: N_(
      "Лейкоциты участвуют в иммунной защите. Врач может оценить их общее число вместе с числом разных видов лейкоцитов.",
    ),
  },
  ferritin: {
    name: N_("Ферритин"),
    short: N_("Белок, связанный с запасами железа в организме."),
    context: N_(
      "Ферритин помогает оценить запасы железа. На его уровень могут влиять и другие процессы, например воспаление.",
    ),
  },
  iron: {
    name: N_("Сывороточное железо"),
    short: N_("Количество железа, измеренное в сыворотке крови."),
    context: N_(
      "Сывороточное железо отражает уровень железа в образце крови. Врач сопоставляет его с другими показателями обмена железа.",
    ),
  },
};
const STATUS = {
  within: { label: N_("В интервале бланка"), tone: "success" },
  below: { label: N_("Ниже интервала бланка"), tone: "warning" },
  above: { label: N_("Выше интервала бланка"), tone: "warning" },
  unavailable: { label: N_("Сравнение недоступно"), tone: "neutral" },
} as const;
const COMPARISON_REASON: Record<LabComparisonReason, string> = {
  "missing-reference": N_("В бланке нет референсного интервала."),
  "unit-mismatch": N_("Единицы результата и интервала различаются."),
  "invalid-reference": N_("Границы интервала в бланке указаны некорректно."),
  "invalid-result": N_("В бланке нет числового результата для сравнения."),
};
export const QUESTIONS = {
  context: N_("Какие другие показатели нужно рассмотреть вместе с этим результатом?"),
  previous: N_("Что изменилось по сравнению с предыдущими результатами?"),
  repeat: N_("Есть ли смысл повторить измерение, и когда это лучше обсудить?"),
  units: N_("В каких единицах нужно сравнивать результат и референс?"),
};

export function suggestVisitQuestions(replies: LabChatResponse[], facts: readonly LabFact[]) {
  if (!replies.length) return [];
  const questions: string[] = [];
  const discussedIron = replies.some(
    ({ intent }) =>
      intent.topic === "iron-cause" ||
      intent.marker === "ferritin" ||
      intent.marker === "iron" ||
      (intent.marker === "hemoglobin" && (intent.topic === "improve" || intent.filter === "below")),
  );
  if (discussedIron) {
    questions.push(N_("Стоит ли обсудить оценку запасов железа?"));
    if (!facts.some((fact) => fact.marker === "ferritin")) {
      questions.push(N_("Что можно узнать без результата ферритина?"));
    }
  }
  if (replies.some((reply) => reply.rows.some((row) => row.reason === "unit-mismatch"))) {
    questions.push(QUESTIONS.units);
  }
  if (replies.some(({ intent }) => intent.topic === "recheck")) {
    questions.push(N_("Как подготовиться, если понадобится повторить этот анализ?"));
  }
  questions.push(
    N_("Какие прошлые результаты взять на приём?"),
    QUESTIONS.context,
    QUESTIONS.repeat,
  );
  return questions.slice(0, 3).map((question) => tr(question));
}
const UNIT_NAMES: Record<string, string> = {
  "g/L": N_("г/л"),
  "g/dL": N_("г/дл"),
  "µg/L": N_("мкг/л"),
  "µmol/L": N_("мкмоль/л"),
  "10⁹/L": N_("10⁹/л"),
};

export function LabFactCard({ row, wording }: { row: LabFact; wording?: "short" | "context" }) {
  const { i18n } = useTranslation();
  const count = new Intl.NumberFormat(i18n.language === "kk" ? "kk-KZ" : "ru-KZ").format;
  const unit = (value: string) => tr(UNIT_NAMES[value] ?? value);
  return (
    <Card>
      <AppText variant={wording ? "title3" : "bodyStrong"} accessibilityRole="header">
        {tr(MARKERS[row.marker].name)}
      </AppText>
      <AppText variant={wording ? "time" : "title3"}>
        {count(row.value)} {unit(row.unit)}
      </AppText>
      {row.reference ? (
        <AppText variant="caption" tone="muted">
          {tr("Интервал бланка: {{range}}", {
            range: `${count(row.reference.min)}–${count(row.reference.max)} ${unit(row.reference.unit)}`,
          })}
        </AppText>
      ) : null}
      <StatusChip label={tr(STATUS[row.status].label)} tone={STATUS[row.status].tone} />
      {row.status === "unavailable" ? (
        <AppText variant="caption" tone="muted">
          {tr(
            COMPARISON_REASON[
              row.reason ?? (row.reference ? "unit-mismatch" : "missing-reference")
            ],
          )}
        </AppText>
      ) : null}
      {wording ? <AppText>{tr(MARKERS[row.marker][wording])}</AppText> : null}
    </Card>
  );
}
