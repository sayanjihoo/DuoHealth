import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Stack } from "expo-router";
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
import { api } from "@/lib/api";
import { space } from "@/theme/tokens";

export default function LabAssistant() {
  const { i18n } = useTranslation();
  const locale = i18n.language === "kk" ? "kk" : "ru";
  const [chatOpen, setChatOpen] = useState(false);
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

  const showChat = preview || example.data?.chatAvailable;

  if (chatOpen && showChat && example.data && example.variables) {
    return (
      <LabChat
        key={example.variables}
        example={example.variables}
        facts={example.data.rows}
        locale={locale}
        preview={preview}
        localOnly={preview && !example.data.labModelPreview}
        onClose={() => setChatOpen(false)}
      />
    );
  }

  return (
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
  );
}

const styles = StyleSheet.create({ group: { gap: space.sm } });
