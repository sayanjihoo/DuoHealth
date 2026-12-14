import { infinitySamples, type AssistantCommand, type NavigationTool } from "@mydoc/shared";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useAppointments } from "@/api/patient";
import { awaitingData } from "@/lib/queryState";
import { useActiveClinic } from "@/state/useActiveClinic";
import { AppText } from "./AppText";
import { AppointmentCard } from "./AppointmentCard";
import { EmptyState, ErrorState, LoadingState } from "./States";
import { Button } from "./Button";
import { Card, Notice, StatusChip } from "./Pieces";
import { N_, tr } from "@/i18n/tr";
import { space } from "@/theme/tokens";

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
    <Card>
      <AppText variant="title2" accessibilityRole="header">
        {tr("Помощник DuoHealth")}
      </AppText>
      <StatusChip
        tone="info"
        label={live ? tr("Без внешней модели · данные из МИС") : tr("Модель только для демо-примеров")}
      />
      <AppText variant="body">{tr("Навигация по клиникам, записи и кабинету пациента.")}</AppText>
      <AppText variant="caption" tone="muted">
        {tr("Не указывайте ИИН, телефоны и медицинские данные.")}
      </AppText>
    </Card>
  );
}

export function InfinitySuggestions({ onPrompt }: { onPrompt: (prompt: string) => void }) {
  const { i18n } = useTranslation();
  const sample = infinitySamples.cardio[i18n.language === "kk" ? "kk" : "ru"];
  return (
    <Card>
      <AppText variant="label">{tr("Что можно спросить")}</AppText>
      <View style={{ gap: space.xs }}>
        <Button variant="quiet" title={sample} onPress={() => onPrompt(sample)} />
        {prompts.map((label) => (
          <Button key={label} variant="quiet" title={tr(label)} onPress={() => onPrompt(tr(label))} />
        ))}
      </View>
    </Card>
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
    <Card>
      <AppText variant="label">{tr("В этой сессии")}</AppText>
      {turns.map(({ request, command }, index) => (
        <View key={index} style={{ gap: space.xs }}>
          <AppText variant="bodyStrong">{request}</AppText>
          <AppText variant="caption" tone="muted">
            {command.kind === "navigate"
              ? tr(actionTitles[command.tool])
              : command.kind === "language"
                ? tr("Язык приложения изменён")
                : tr("Каталог и подбор")}
          </AppText>
        </View>
      ))}
      <Button variant="quiet" title={tr("Очистить историю")} onPress={onClear} />
    </Card>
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
