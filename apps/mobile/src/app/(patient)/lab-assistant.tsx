import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { LabExampleResponseSchema, type LabExampleId } from "@mydoc/shared";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, Notice, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { ErrorState } from "@/components/States";
import { tr } from "@/i18n/tr";
import { EXAMPLES, QUESTIONS, LabFactCard } from "@/components/labContent";
import { LabChat } from "@/components/LabChat";
import { LabVisitQuestions } from "@/components/LabVisitQuestions";
import { api } from "@/lib/api";
import { useSession } from "@/state/session";
import { space } from "@/theme/tokens";

export default function LabAssistant() {
  const router = useRouter();
  const { visit: param } = useLocalSearchParams<{ visit?: string }>();
  const visit =
    typeof param === "string" && /^[a-z0-9-]{1,64}\.[1-9]\d{0,15}$/.test(param) ? param : undefined;
  const owner = useSession((session) => session.me?.userId);
  const { i18n } = useTranslation();
  const locale = i18n.language === "kk" ? "kk" : "ru";
  const [chatOpen, setChatOpen] = useState(false);
  const [visitDraft, setVisitDraft] = useState<string[] | null>(null);
  const preview =
    Constants.expoConfig?.extra?.labChatPreview === true ||
    process.env.EXPO_PUBLIC_LAB_CHAT_PREVIEW === "1";
  const example = useMutation({
    mutationFn: (id: LabExampleId) =>
      api("/v1/patient/assistant/lab-example", {
        method: "POST",
        body: { example: id, locale },
        schema: LabExampleResponseSchema,
      }),
  });

  const showVisitQuestions = preview || visit !== undefined;
  const usePreviewModel =
    preview || (visit !== undefined && example.data?.labModelPreview === true);
  const showChat = showVisitQuestions || example.data?.chatAvailable;
  const visitQuestions =
    showVisitQuestions && owner && example.variables && visitDraft ? (
      <LabVisitQuestions
        key={`${example.variables}:${visit ?? "general"}`}
        example={example.variables}
        owner={owner}
        visit={visit}
        suggested={visitDraft}
        onClose={() => setVisitDraft(null)}
        onBook={() => {
          setVisitDraft(null);
          router.push("/book");
        }}
      />
    ) : null;

  if (chatOpen && showChat && example.data && example.variables) {
    return (
      <>
        <LabChat
          key={example.variables}
          example={example.variables}
          facts={example.data.rows}
          locale={locale}
          preview={usePreviewModel}
          localOnly={usePreviewModel ? !example.data.labModelPreview : !example.data.chatAvailable}
          onVisitQuestions={showVisitQuestions && owner ? setVisitDraft : undefined}
          onClose={() => setChatOpen(false)}
        />
        {visitQuestions}
      </>
    );
  }

  return (
    <>
      <Screen topInset={false}>
        <Stack.Screen options={{ title: tr("Пояснить анализ") }} />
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
            {showChat ? (
              <Button title={tr("Обсудить анализ")} onPress={() => setChatOpen(true)} />
            ) : null}
            {showVisitQuestions && owner ? (
              <Button
                title={tr("Вопросы к приёму")}
                variant="secondary"
                onPress={() => setVisitDraft([])}
              />
            ) : null}
            {example.data.rows.map((row) => (
              <LabFactCard key={row.marker} row={row} wording={row.wording} />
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
      {visitQuestions}
    </>
  );
}

const styles = StyleSheet.create({ group: { gap: space.sm } });
