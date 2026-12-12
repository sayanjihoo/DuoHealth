import { useRef, useState, type ComponentRef } from "react";
import { StyleSheet, View, type ScrollView } from "react-native";
import { Stack, useRouter } from "expo-router";
import {
  LAB_CHAT_MAX_CONTEXT,
  LAB_CHAT_MAX_INPUT,
  LabChatResponseSchema,
  groundLabChat,
  parseLabChat,
  type LabChatRequest,
  type LabChatResponse,
  type LabExampleId,
  type LabFact,
} from "@mydoc/shared";
import { N_, tr } from "@/i18n/tr";
import { api } from "@/lib/api";
import { useOffline } from "@/lib/network";
import { colors, radius, space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { Field } from "./Field";
import { Card, StatusChip } from "./Pieces";
import { Screen } from "./Screen";
import { EXAMPLES, LabFactCard, MARKERS, QUESTIONS, suggestVisitQuestions } from "./labContent";

const STARTERS = [
  N_("Что в моём бланке ниже интервала?"),
  N_("Как повысить показатель ниже интервала?"),
  N_("Почему сравнение недоступно?"),
  N_("Что спросить у врача по этому бланку?"),
];

type Turn = {
  id: number;
  text: string;
  request: LabChatRequest;
  reply?: LabChatResponse;
};

type Props = {
  example: LabExampleId;
  locale: LabChatRequest["locale"];
  facts: readonly LabFact[];
  onClose: () => void;
  onVisitQuestions?: (suggested: string[]) => void;
  preview?: boolean;
  localOnly?: boolean;
};

export function LabChat({
  example,
  locale,
  facts,
  onClose,
  onVisitQuestions,
  preview,
  localOnly,
}: Props) {
  const router = useRouter();
  const offline = useOffline();
  const [draft, setDraft] = useState("");
  const draftInput = useRef("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const nextId = useRef(0);
  const historyView = useRef<ComponentRef<typeof ScrollView>>(null);
  const followEnd = useRef(true);
  const discussion = turns
    .slice(-LAB_CHAT_MAX_CONTEXT)
    .flatMap(({ reply }) =>
      reply && reply.intent.topic !== "clarify" && reply.intent.topic !== "clinical" ? [reply] : [],
    );

  function writeReply(id: number, reply: LabChatResponse) {
    setTurns((existing) => existing.map((turn) => (turn.id === id ? { ...turn, reply } : turn)));
  }

  async function answer(turn: Turn) {
    if (locked.current) return;
    const local = groundLabChat(turn.request, facts);
    const { topic } = local.intent;
    if (localOnly || topic === "clinical" || topic === "clarify") {
      writeReply(turn.id, local);
      return;
    }
    if (offline) {
      writeReply(turn.id, { ...local, provider: "fallback" });
      return;
    }

    locked.current = true;
    setPending(true);
    try {
      const reply = await api("/v1/patient/assistant/lab-chat", {
        method: "POST",
        body: turn.request,
        schema: LabChatResponseSchema,
      });
      writeReply(turn.id, reply);
    } catch {
      writeReply(turn.id, { ...local, provider: "fallback" });
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  function send(text: string) {
    const message = text.trim().slice(0, LAB_CHAT_MAX_INPUT);
    if (locked.current || !message) return;
    const history = turns
      .flatMap(({ reply }) => (reply ? [reply.intent] : []))
      .slice(-LAB_CHAT_MAX_CONTEXT);
    const turn = {
      id: nextId.current++,
      text: message,
      request: {
        example,
        locale,
        current: parseLabChat(message),
        history,
        ...(preview ? { preview: true as const } : {}),
      },
    };
    followEnd.current = true;
    draftInput.current = "";
    setDraft("");
    setTurns((existing) => [...existing, turn]);
    void answer(turn);
  }

  return (
    <Screen
      topInset={false}
      header={
        <View style={styles.context}>
          <View style={styles.form}>
            <AppText variant="bodyStrong" accessibilityRole="header">
              {tr(EXAMPLES[example])}
            </AppText>
            <AppText variant="caption" tone="muted">
              {tr("Учебные данные")}
            </AppText>
          </View>
          <Button variant="quiet" title={tr("К бланку")} onPress={onClose} />
        </View>
      }
      scrollRef={historyView}
      scrollEvents={{
        scrollEventThrottle: 32,
        onScroll: ({ nativeEvent }) => {
          const { contentSize, contentOffset, layoutMeasurement } = nativeEvent;
          followEnd.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 64;
        },
        onContentSizeChange: () => {
          if (followEnd.current) historyView.current?.scrollToEnd({ animated: false });
        },
      }}
      footer={
        <View style={styles.composer}>
          <Field
            label={tr("Ваш вопрос")}
            placeholder={tr("Спросите о показателе")}
            multiline
            maxLength={LAB_CHAT_MAX_INPUT}
            value={draft}
            onChangeText={(value) => {
              draftInput.current = value;
              setDraft(value);
            }}
            autoComplete="off"
            style={styles.input}
          />
          <Button
            title={tr("Отправить")}
            loading={pending}
            disabled={!draft.trim()}
            onPress={() => send(draftInput.current)}
          />
        </View>
      }
    >
      <Stack.Screen options={{ title: tr("Обсудить анализ") }} />
      {turns.length === 0 ? (
        <View style={styles.heading}>
          <AppText tone="muted">
            {tr("Задайте вопрос об учебном бланке. Можно уточнять ответ в следующем сообщении.")}
          </AppText>
          {STARTERS.map((starter) => (
            <Button
              key={starter}
              title={tr(starter)}
              variant="secondary"
              onPress={() => send(tr(starter))}
            />
          ))}
        </View>
      ) : null}
      {turns.map((turn, index) => (
        <View key={turn.id} style={styles.thread}>
          <View style={styles.user}>
            <AppText variant="caption" tone="primary">
              {tr("Вы")}
            </AppText>
            <AppText>{turn.text}</AppText>
          </View>
          {turn.reply ? (
            <ChatReply
              reply={turn.reply}
              discussedIron={turn.request.history.some((intent) => intent.topic === "iron-cause")}
              retry={
                index === turns.length - 1 && !pending && turn.reply.provider === "fallback"
                  ? () => void answer(turn)
                  : undefined
              }
              book={() => router.push("/book")}
            />
          ) : (
            <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
              {tr("Готовится ответ…")}
            </AppText>
          )}
        </View>
      ))}
      {onVisitQuestions && discussion.length > 0 && !pending ? (
        <Button
          title={tr("Собрать вопросы врачу")}
          variant="secondary"
          onPress={() => onVisitQuestions(suggestVisitQuestions(discussion, facts))}
        />
      ) : null}
    </Screen>
  );
}

function describeReply(reply: LabChatResponse, discussedIron: boolean): string {
  const { intent, rows } = reply;
  const marker = intent.marker ? MARKERS[intent.marker] : null;
  const fact = rows[0];
  if (intent.followUp === "requirement" && intent.topic === "recheck") {
    return tr("Правила зависят от анализа. Уточните в лаборатории, нужно ли сдавать его натощак.");
  }
  if (intent.followUp === "consumed" && intent.topic === "recheck" && reply.focus !== "coffee") {
    return tr("Скажите в лаборатории, что и когда вы ели или пили перед анализом.");
  }
  if (intent.followUp && intent.topic === "clarify") {
    return intent.followUp === "consumed"
      ? tr("Что именно вы уже выпили или съели перед анализом?")
      : tr("Какое условие или действие вы имеете в виду?");
  }
  if (intent.topic === "recheck" && (reply.focus === "coffee" || reply.focus === "fasting")) {
    if (intent.detail) {
      return tr(
        "Еда и напитки могут влиять на некоторые результаты. Поэтому лаборатория уточняет условия сдачи. Правила зависят от конкретного анализа.",
      );
    }
    return tr(
      "Если анализ назначен натощак, обычно разрешена только простая вода. Уточни правила именно этого анализа в лаборатории. Если уже выпил кофе, скажи об этом перед сдачей.",
    );
  }
  if (intent.topic === "recheck" && reply.focus === "exercise") {
    return tr(
      "Перед некоторыми анализами лаборатория просит избегать интенсивной нагрузки. Уточни условия для своего исследования. Если уже тренировался, скажи об этом перед сдачей.",
    );
  }
  if (intent.topic === "food" && reply.focus === "vitamin-c") {
    return tr(
      "Витамин C помогает усваивать железо из растительной пищи. Это общая информация о питании. Если показатель изменился, обсуди с врачом причину изменения и нужны ли дополнительные анализы.",
    );
  }
  if (intent.topic === "compare" && reply.focus === "trend") {
    return tr(
      "Для сравнения с прошлым разом нужны предыдущий результат, дата и единицы измерения. Сохрани оба бланка и сравнивай одинаковые показатели с учётом лабораторных интервалов.",
    );
  }
  switch (intent.topic) {
    case "improve":
      if (!marker) {
        if (!rows.length && intent.filter === "below") {
          return tr(
            "В этом бланке нет значений ниже интервала. Какой показатель ты хочешь обсудить?",
          );
        }
        if (!rows.length && intent.filter === "above") {
          return tr(
            "В этом бланке нет значений выше интервала. Какой показатель ты хочешь обсудить?",
          );
        }
        return tr("Какой показатель ты хочешь изменить? Напиши его название из бланка.");
      }
      if (!fact) {
        return tr("В этом учебном бланке нет показателя «{{marker}}».", {
          marker: tr(marker.name),
        });
      }
      if (fact.status === "within") {
        return tr(
          "Показатель «{{marker}}» в интервале этого бланка. Если ты спрашиваешь из-за симптомов или прошлых результатов, расскажи об этом врачу.",
          { marker: tr(marker.name) },
        );
      }
      if (fact.status === "unavailable") {
        return tr(
          "Для этого показателя сравнение недоступно. Причина указана ниже. Перед обсуждением изменений уточни референс и единицы измерения.",
        );
      }
      if (fact.marker === "hemoglobin" && fact.status === "below") {
        return tr(
          "В этом бланке гемоглобин ниже интервала. Как его повысить, зависит от причины. Возьми прошлые анализы на приём и спроси врача, нужно ли проверить запасы железа, например по ферритину, и когда повторить общий анализ крови.",
        );
      }
      return tr(
        "Как скорректировать показатель «{{marker}}», зависит от причины его изменения. Сравни его с предыдущими анализами, если они есть, и спроси врача, нужны ли дополнительные показатели или повторное измерение.",
        { marker: tr(marker.name) },
      );
    case "causes":
      if (marker && !fact) {
        return tr("В этом учебном бланке нет показателя «{{marker}}».", {
          marker: tr(marker.name),
        });
      }
      return marker
        ? `${tr(marker.context)} ${tr("Причину изменения обсуждают с учётом других показателей, предыдущих анализов и самочувствия.")}`
        : tr(
            "На результат могут влиять условия сдачи и состояние человека. Назови показатель, чтобы мы обсудили именно его.",
          );
    case "food":
      if (intent.marker && !fact) {
        return tr("В этом учебном бланке нет показателя «{{marker}}».", {
          marker: tr(MARKERS[intent.marker].name),
        });
      }
      return intent.marker === "hemoglobin" ||
        intent.marker === "ferritin" ||
        intent.marker === "iron"
        ? tr(
            "Железо содержится в мясе, бобовых и обогащённых крупах. Это общие примеры продуктов. Если показатель изменился, спроси врача, связана ли причина с запасами железа и поможет ли изменение питания.",
          )
        : tr(
            "По одному результату нельзя подобрать питание. Скажи, какой показатель тебя интересует, и я объясню, что с ним можно обсудить у врача.",
          );
    case "recheck":
      return tr(
        "Перед повторным анализом уточни в лаборатории, нужно ли приходить натощак и в какое время. Сохрани результаты с датами и единицами. Когда повторять анализ, стоит обсудить с врачом.",
      );
    case "concern":
      return tr(
        "Один показатель показывает, где значение находится относительно интервала бланка. Срочность оценивают вместе с самочувствием и другими результатами. Если тебя беспокоят симптомы, свяжись с врачом и покажи ему бланк.",
      );
    case "clarify":
      return tr(
        "Что хотите уточнить: название показателя, сравнение с интервалом или вопросы врачу?",
      );
    case "clinical":
      return tr(
        "Диагноз и решение о лечении требуют оценки врача. Можно подготовить вопросы и выбрать время приёма.",
      );
    case "iron-cause":
      return tr(
        "По одному показателю нельзя установить причину изменения. Спросите врача, какие другие результаты помогут разобраться.",
      );
    case "visit":
      if (discussedIron) {
        return tr(
          "Спросите врача, стоит ли оценить запасы железа и какие прошлые результаты взять на приём.",
        );
      }
      return tr(
        "Возьмите этот бланк и прошлые результаты, если они есть. Вот что можно обсудить с врачом.",
      );
    case "compare":
      return marker && !rows.length
        ? tr("В этом учебном бланке нет показателя «{{marker}}».", { marker: tr(marker.name) })
        : tr(
            "Сравнение использует единицы и интервал именно этого бланка. Если сравнение невозможно, под показателем указана причина.",
          );
    case "presence":
    case "explain":
      if (!marker) return tr("Уточните, пожалуйста, название показателя.");
      if (!rows.length) {
        return tr("В этом учебном бланке нет показателя «{{marker}}».", {
          marker: tr(marker.name),
        });
      }
      return tr(intent.detail || intent.topic === "presence" ? marker.context : marker.short);
    case "results":
      if (rows.length) return tr("Вот подходящие показатели из учебного бланка.");
      if (marker) {
        return tr(
          "Для показателя «{{marker}}» в этом бланке нет результата, подходящего под запрос.",
          {
            marker: tr(marker.name),
          },
        );
      }
      return tr("В этом учебном бланке нет показателей, подходящих под запрос.");
  }
}

function ChatReply({
  reply,
  discussedIron,
  retry,
  book,
}: {
  reply: LabChatResponse;
  discussedIron: boolean;
  retry: (() => void) | undefined;
  book: () => void;
}) {
  const modelUsed = reply.mode === "model" && reply.provider === "used";
  const modelAnswer = modelUsed ? reply.answer : undefined;
  const guidance = modelUsed ? reply.guidance : null;
  const showVisit = reply.intent.topic === "visit";
  const showBooking =
    showVisit ||
    reply.intent.topic === "clinical" ||
    reply.intent.topic === "improve" ||
    reply.intent.topic === "concern";
  return (
    <>
      <Card>
        <StatusChip
          tone="info"
          label={modelAnswer ? tr("С использованием ИИ") : tr("Локальный режим")}
        />
        <AppText accessibilityLiveRegion="polite">
          {modelAnswer ?? describeReply(reply, discussedIron)}
        </AppText>
        {guidance ? <AppText variant="bodyStrong">{guidance}</AppText> : null}
        {showVisit ? (
          <>
            <AppText>{tr(QUESTIONS.context)}</AppText>
            <AppText>{tr(QUESTIONS.repeat)}</AppText>
          </>
        ) : null}
        {reply.provider === "fallback" ? (
          <AppText variant="caption" tone="muted">
            {tr("Сейчас доступно готовое пояснение.")}
          </AppText>
        ) : null}
        {retry ? <Button variant="secondary" title={tr("Повторить")} onPress={retry} /> : null}
        {showBooking ? <Button title={tr("Подобрать время")} onPress={book} /> : null}
      </Card>
      {reply.rows.map((row) => (
        <LabFactCard key={row.marker} row={row} />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  context: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderBottomColor: colors.line,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingLeft: space.lg,
  },
  form: { flex: 1, minWidth: 0, gap: space.xxs, paddingVertical: space.sm },
  heading: { gap: space.sm },
  thread: { gap: space.sm },
  user: {
    alignSelf: "flex-end",
    maxWidth: "90%",
    backgroundColor: colors.primarySoft,
    padding: space.md,
    borderRadius: radius.lg,
    gap: space.xs,
  },
  composer: {
    backgroundColor: colors.paper,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    padding: space.md,
    gap: space.sm,
  },
  input: { maxHeight: 120, textAlignVertical: "top" },
});
