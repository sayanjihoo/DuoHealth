import { infinitySamples, type AssistantCommand, type NavigationTool } from "@mydoc/shared";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useAppointments } from "@/api/patient";
import { awaitingData } from "@/lib/queryState";
import { useActiveClinic } from "@/state/useActiveClinic";
import { AppText } from "./AppText";
import { AppointmentCard } from "./AppointmentCard";
import { EmptyState, ErrorState, LoadingState } from "./States";
import { Button } from "./Button";
import { Card, Notice } from "./Pieces";
import { N_, tr } from "@/i18n/tr";
import { colors, radius, space } from "@/theme/tokens";

const actionTitles: Record<NavigationTool, string> = {
  get_my_appointments: N_("Мои предстоящие записи"),
  get_approved_visit_preparation: N_("Как подготовиться к визиту"),
  open_medical_documents: N_("Документы"),
  open_waitlist: N_("Лист ожидания"),
  open_booking: N_("Обычная запись"),
};
const prompts = [
  N_("Покажи клиники"),
  N_("Мои предстоящие записи"),
  N_("Сколько стоит консультация кардиолога?"),
];

export function InfinityIntro({ live = false }: { live?: boolean }) {
  return (
    <View style={styles.intro}>
      <View style={styles.introHead}>
        <View style={styles.glyph}>
          <Ionicons name="infinite" size={22} color={colors.midnight} />
        </View>
        <View style={styles.flex}>
          <AppText variant="title3" tone="onMidnight" accessibilityRole="header">
            {tr("Помощник DuoHealth")}
          </AppText>
          <AppText variant="caption" tone="lime">
            {live ? tr("Без внешней модели · данные из МИС") : tr("Модель только для демо-примеров")}
          </AppText>
        </View>
      </View>
      <AppText variant="body" tone="onMidnight">
        {tr("Навигация по клиникам, записи и кабинету пациента.")}
      </AppText>
      <View style={styles.privacy}>
        <Ionicons name="shield-checkmark-outline" size={16} color={colors.onMidnightMuted} />
        <AppText variant="caption" tone="onMidnightMuted" style={styles.flex}>
          {tr("Не указывайте ИИН, телефоны и медицинские данные.")}
        </AppText>
      </View>
    </View>
  );
}

function PromptChip({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
    >
      <Ionicons name="arrow-forward" size={14} color={colors.primary} />
      <AppText variant="label" tone="primary" style={styles.chipText}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function InfinitySuggestions({ onPrompt }: { onPrompt: (prompt: string) => void }) {
  const { i18n } = useTranslation();
  const sample = infinitySamples.cardio[i18n.language === "kk" ? "kk" : "ru"];
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="label" tone="muted">
        {tr("Что можно спросить")}
      </AppText>
      <View style={styles.chips}>
        <PromptChip label={sample} onPress={() => onPrompt(sample)} />
        {prompts.map((label) => (
          <PromptChip key={label} label={tr(label)} onPress={() => onPrompt(tr(label))} />
        ))}
      </View>
    </View>
  );
}

export type AssistantTurn = { request: string; command: AssistantCommand };

export function InfinityHistory({
  turns,
  onClear,
}: {
  turns: AssistantTurn[];
  onClear: () => void;
}) {
  if (!turns.length) return null;
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="label" tone="muted">
        {tr("В этой сессии")}
      </AppText>
      {turns.map(({ request, command }, index) => (
        <View key={index} style={{ gap: space.xs }}>
          <View style={styles.mine}>
            <AppText variant="body" tone="onMidnight">
              {request}
            </AppText>
          </View>
          <View style={styles.reply}>
            <Ionicons name="infinite" size={14} color={colors.primary} />
            <AppText variant="caption" tone="muted">
              {command.kind === "navigate"
                ? tr(actionTitles[command.tool])
                : command.kind === "language"
                  ? tr("Язык приложения изменён")
                  : tr("Каталог и подбор")}
            </AppText>
          </View>
        </View>
      ))}
      <Button variant="quiet" title={tr("Очистить историю")} onPress={onClear} />
    </View>
  );
}

export function InfinityAction({
  command,
  onNavigate,
}: {
  command: AssistantCommand;
  onNavigate: (tool: NavigationTool) => void;
}) {
  if (command.kind === "unsupported") {
    return (
      <Notice
        title={tr("Помощник помогает найти клинику, услугу или нужный раздел. Медицинские вопросы обсудите с врачом.")}
      />
    );
  }
  if (command.kind === "language") {
    return <Notice title={tr("Язык приложения изменён")} />;
  }
  if (command.kind !== "navigate") return null;
  return (
    <>
      <Card>
        <AppText variant="title3">{tr(actionTitles[command.tool])}</AppText>
        {command.tool === "get_approved_visit_preparation" ? (
          <AppText variant="body">
            {tr("Откройте запись и проверьте инструкции клиники. Если их нет, уточните подготовку у клиники.")}
          </AppText>
        ) : null}
        {command.tool === "get_my_appointments" ? (
          <AppText variant="body">
            {tr("Перенос и отмена доступны в карточке записи, если это разрешено клиникой.")}
          </AppText>
        ) : null}
        <Button title={tr(actionTitles[command.tool])} onPress={() => onNavigate(command.tool)} />
      </Card>
      {command.tool === "get_my_appointments" || command.tool === "get_approved_visit_preparation" ? (
        <InfinityUpcoming />
      ) : null}
    </>
  );
}

function InfinityUpcoming() {
  const router = useRouter();
  const query = useAppointments("upcoming");
  const { accentOf } = useActiveClinic("records");
  if (awaitingData(query)) return <LoadingState />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const list = query.data?.appointments ?? [];
  return (
    <View style={{ gap: space.sm }}>
      {query.data?.unavailableClinics.length ? <Notice title={tr("Список может быть неполным")} /> : null}
      {list.length ? list.slice(0, 3).map((appointment) => (
        <AppointmentCard
          key={appointment.place.clinicId + ":" + appointment.id}
          appointment={appointment}
          accent={accentOf(appointment.place.clinicId)}
          onPress={() => router.push({
            pathname: "/appointment/[clinicId]/[id]",
            params: {
              clinicId: appointment.place.clinicId,
              id: String(appointment.id),
              scope: "upcoming",
            },
          })}
        />
      )) : <EmptyState title={tr("Предстоящих записей нет")} />}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: {
    backgroundColor: colors.midnight,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
  },
  introHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  glyph: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.lime,
    alignItems: "center",
    justifyContent: "center",
  },
  privacy: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.midnightRaised,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    minHeight: 44,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    maxWidth: "100%",
  },
  chipPressed: { backgroundColor: colors.primarySoft },
  chipText: { flexShrink: 1 },
  mine: {
    alignSelf: "flex-end",
    maxWidth: "88%",
    backgroundColor: colors.primary,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.lg,
    borderBottomRightRadius: radius.sm / 2,
  },
  reply: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    alignSelf: "flex-start",
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.lg,
    borderBottomLeftRadius: radius.sm / 2,
    backgroundColor: colors.sunken,
  },
});
