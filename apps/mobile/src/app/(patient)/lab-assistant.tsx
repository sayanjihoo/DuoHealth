import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  LabExampleResponseSchema,
  type LabComparisonReason,
  type LabExampleId,
} from "@mydoc/shared";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, Notice, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { ErrorState } from "@/components/States";
import { N_, tr } from "@/i18n/tr";
import { api } from "@/lib/api";
import { space } from "@/theme/tokens";

const EXAMPLES = {
  "blood-count": N_("Общий анализ крови"),
  "iron-panel": N_("Показатели обмена железа"),
  "unit-check": N_("Пример с разными единицами"),
};
const MARKERS = {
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
const QUESTIONS = {
  context: N_("Какие другие показатели нужно рассмотреть вместе с этим результатом?"),
  previous: N_("Что изменилось по сравнению с предыдущими результатами?"),
  repeat: N_("Есть ли смысл повторить измерение, и когда это лучше обсудить?"),
  units: N_("В каких единицах нужно сравнивать результат и референс?"),
};
const UNIT_NAMES: Record<string, string> = {
  "g/L": N_("г/л"),
  "g/dL": N_("г/дл"),
  "µg/L": N_("мкг/л"),
  "µmol/L": N_("мкмоль/л"),
  "10⁹/L": N_("10⁹/л"),
};

export default function LabAssistant() {
  const { i18n } = useTranslation();
  const locale = i18n.language === "kk" ? "kk" : "ru";
  const count = (n: number) => new Intl.NumberFormat(locale === "kk" ? "kk-KZ" : "ru-KZ").format(n);
  const unit = (value: string) => tr(UNIT_NAMES[value] ?? value);
  const example = useMutation({
    mutationFn: (id: LabExampleId) =>
      api("/v1/patient/assistant/lab-example", {
        method: "POST",
        body: { example: id, locale },
        schema: LabExampleResponseSchema,
      }),
  });

  return (
    <Screen topInset={false}>
      <Notice
        title={tr("Учебный пример · вымышленные данные")}
        body={tr(
          "Экран поясняет показатели учебного бланка. По нему нельзя определить диагноз, прогноз или лечение.",
        )}
      />
      <View style={styles.group}>
        {(Object.keys(EXAMPLES) as LabExampleId[]).map((id) => (
          <Button
            key={id}
            variant={example.variables === id ? "primary" : "secondary"}
            title={tr(EXAMPLES[id])}
            loading={example.isPending && example.variables === id}
            disabled={example.isPending}
            onPress={() => example.mutate(id)}
          />
        ))}
      </View>
      {example.error ? (
        <ErrorState
          error={example.error}
          onRetry={example.variables ? () => example.mutate(example.variables!) : undefined}
        />
      ) : null}
      {example.data ? (
        <>
          <StatusChip
            tone="info"
            label={
              example.data.mode === "model"
                ? tr("Демо · формулировки подобраны ИИ")
                : tr("Демо · готовые пояснения")
            }
          />
          {example.data.rows.map((row) => (
            <Card key={row.marker}>
              <AppText variant="title3" accessibilityRole="header">
                {tr(MARKERS[row.marker].name)}
              </AppText>
              <AppText variant="time">
                {count(row.value)} {unit(row.unit)}
              </AppText>
              <AppText variant="caption" tone="muted">
                {row.reference
                  ? tr("Интервал бланка: {{range}}", {
                      range: `${count(row.reference.min)}–${count(row.reference.max)} ${unit(row.reference.unit)}`,
                    })
                  : null}
              </AppText>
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
              <AppText>{tr(MARKERS[row.marker][row.wording])}</AppText>
            </Card>
          ))}
          <Card>
            <AppText variant="title3" accessibilityRole="header">
              {tr("Что спросить у врача")}
            </AppText>
            {example.data.questions.map((key, index) => (
              <AppText key={key}>
                {index + 1}. {tr(QUESTIONS[key])}
              </AppText>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ group: { gap: space.sm } });
