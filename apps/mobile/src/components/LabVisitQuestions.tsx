import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from "react-native";
import type { LabExampleId } from "@mydoc/shared";
import { EXAMPLES } from "./labContent";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { Card, Notice } from "./Pieces";
import { Field } from "./Field";
import { Screen } from "./Screen";
import { tr } from "@/i18n/tr";
import {
  VISIT_QUESTION_LENGTH,
  VISIT_QUESTION_LIMIT,
  readVisitQuestions,
  writeVisitQuestions,
} from "@/lib/visitQuestions";
import { useSession } from "@/state/session";
import { colors, radius, space, touch } from "@/theme/tokens";

type Question = { id: number; text: string; selected: boolean };

export function LabVisitQuestions({
  example,
  owner,
  visit,
  suggested,
  onClose,
  onBook,
}: {
  example: LabExampleId;
  owner: string;
  visit?: string;
  suggested: string[];
  onClose: () => void;
  onBook: () => void;
}) {
  const [items, setItems] = useState<Question[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    let active = true;
    void readVisitQuestions(example, owner, visit).then(
      (previous) => {
        if (!active) return;
        const texts = [...new Set([...previous, ...suggested])].slice(0, VISIT_QUESTION_LIMIT);
        setItems(
          texts.map((text, id) => ({
            id,
            text,
            selected: !previous.length || previous.includes(text),
          })),
        );
      },
      () => {
        if (active) setLoadFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [example, owner, visit, suggested, loadAttempt]);

  function update(id: number, change: Partial<Pick<Question, "text" | "selected">>) {
    setItems(
      (current) => current?.map((item) => (item.id === id ? { ...item, ...change } : item)) ?? null,
    );
    setSaved(false);
  }

  async function save() {
    const session = useSession.getState();
    if (
      !items ||
      savingRef.current ||
      session.status !== "signedIn" ||
      session.me?.userId !== owner
    )
      return;
    savingRef.current = true;
    setSaving(true);
    setSaveFailed(false);
    const chosen = [
      ...new Set(
        items
          .filter((item) => item.selected)
          .map((item) => item.text.trim())
          .filter(Boolean),
      ),
    ];
    try {
      await writeVisitQuestions(example, owner, chosen, visit);
      setItems(chosen.map((text, id) => ({ id, text, selected: true })));
      setSaved(true);
    } catch {
      setSaveFailed(true);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <Screen>
        <View style={styles.header}>
          <View style={styles.title}>
            <AppText variant="title2" accessibilityRole="header">
              {tr("Вопросы к приёму")}
            </AppText>
            <AppText tone="muted" variant="caption">
              {tr(EXAMPLES[example])}
            </AppText>
          </View>
          <Button title={tr("Закрыть")} variant="quiet" onPress={onClose} disabled={saving} />
        </View>
        {loadFailed ? (
          <Card>
            <AppText tone="danger">{tr("Не удалось открыть вопросы.")}</AppText>
            <Button
              title={tr("Повторить")}
              onPress={() => {
                setLoadFailed(false);
                setLoadAttempt((attempt) => attempt + 1);
              }}
            />
          </Card>
        ) : items === null ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            {items.length ? (
              <AppText tone="muted">
                {tr(
                  "Выберите и при необходимости отредактируйте вопросы. Список сохранится на этом устройстве.",
                )}
              </AppText>
            ) : (
              <AppText tone="muted">
                {tr("В списке пока нет вопросов. Их можно собрать в чате этого бланка.")}
              </AppText>
            )}
            {items.map((item, index) => (
              <Card key={item.id}>
                <View style={styles.actions}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityLabel={tr("Включить вопрос {{number}}", { number: index + 1 })}
                    accessibilityState={{ checked: item.selected, disabled: saving }}
                    disabled={saving}
                    onPress={() => update(item.id, { selected: !item.selected })}
                    style={[styles.check, item.selected && styles.checked]}
                  >
                    <AppText variant="bodyStrong" tone={item.selected ? "onPrimary" : "primary"}>
                      {item.selected ? "✓" : "○"}
                    </AppText>
                    <AppText tone={item.selected ? "onPrimary" : "primary"}>
                      {tr("В список")}
                    </AppText>
                  </Pressable>
                  <Button
                    title={tr("Убрать")}
                    accessibilityLabel={tr("Убрать вопрос {{number}}", { number: index + 1 })}
                    variant="quiet"
                    disabled={saving}
                    onPress={() => {
                      setItems(
                        (current) => current?.filter((question) => question.id !== item.id) ?? null,
                      );
                      setSaved(false);
                    }}
                  />
                </View>
                <Field
                  label={tr("Вопрос {{number}}", { number: index + 1 })}
                  value={item.text}
                  editable={!saving}
                  maxLength={VISIT_QUESTION_LENGTH}
                  multiline
                  onChangeText={(text) => update(item.id, { text })}
                />
              </Card>
            ))}
            {saveFailed ? (
              <Notice title={tr("Не удалось сохранить вопросы. Попробуйте ещё раз.")} />
            ) : null}
            {saved ? (
              <AppText tone="primary" accessibilityLiveRegion="polite">
                {tr("Список обновлён")}
              </AppText>
            ) : (
              <Button title={tr("Сохранить список")} onPress={() => void save()} loading={saving} />
            )}
          </>
        )}
        <Button
          variant="secondary"
          title={tr("Подобрать время")}
          onPress={onBook}
          disabled={saving}
        />
      </Screen>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  title: { flex: 1, minWidth: 0, gap: space.xs },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  check: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: touch,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    gap: space.sm,
  },
  checked: { backgroundColor: colors.primary, borderColor: colors.primary },
});
