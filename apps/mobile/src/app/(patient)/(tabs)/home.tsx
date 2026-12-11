import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useInbox } from "@/api/inbox";
import { useAppointments } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { AppointmentCard } from "@/components/AppointmentCard";
import { Button } from "@/components/Button";
import { visitResultsHref } from "@/components/InboxView";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { ListGroup, ListRow } from "@/components/ListRow";
import { Notice, SectionTitle } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { useActiveClinic } from "@/state/useActiveClinic";
import { useSession } from "@/state/session";
import { space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

export default function PatientHome() {
  const { t } = useTranslation();
  const router = useRouter();
  const me = useSession((s) => s.me);
  const { query, clinics, accentOf } = useActiveClinic("records");
  const upcoming = useAppointments("upcoming");
  const inbox = useInbox();
  const unread = inbox.data?.unread ?? 0;
  const offer = inbox.data?.items.find((i) => i.kind === "waitlist.offer" && !i.read);
  const results = inbox.data?.items.find((i) => i.kind === "visit.results" && !i.read);
  const firstName = me?.displayName.split(" ")[1] ?? me?.displayName ?? "";
  const list = upcoming.data?.appointments ?? [];
  const next = list[0];

  const refresh = () => {
    void query.refetch();
    void upcoming.refetch();
  };

  return (
    <Screen
      header={<ClinicRibbon purpose="records" />}
      refreshing={query.isRefetching || upcoming.isRefetching}
      onRefresh={refresh}
    >
      <AppText variant="title2" accessibilityRole="header">
        {t("patient.greeting", { name: firstName })}
      </AppText>

      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.isSuccess && clinics.length === 0 ? (
        <EmptyState title={t("clinic.none")} body={t("clinic.noneHint")} />
      ) : null}

      {offer ? (
        <Notice
          tone="success"
          icon="flash-outline"
          title={tr("Появилось более раннее время")}
          body={tr("Нажмите, чтобы записаться или перенести запись в одно касание.")}
          onPress={() => router.push("/notifications")}
        />
      ) : null}

      {results ? (
        <Notice
          tone="info"
          icon="document-text-outline"
          title={tr("Готовы результаты приёма")}
          body={tr("Протокол или документ врача — нажмите, чтобы посмотреть.")}
          onPress={() => router.push(visitResultsHref(results))}
        />
      ) : null}

      <View style={styles.section}>
        <SectionTitle>{t("patient.nextVisit")}</SectionTitle>
        {awaitingData(upcoming) ? <LoadingState /> : null}
        {upcoming.error ? (
          <ErrorState error={upcoming.error} onRetry={() => void upcoming.refetch()} />
        ) : null}
        {next ? (
          <AppointmentCard
            appointment={next}
            accent={accentOf(next.place.clinicId)}
            onPress={() =>
              router.push({
                pathname: "/appointment/[clinicId]/[id]",
                params: { clinicId: next.place.clinicId, id: String(next.id), scope: "upcoming" },
              })
            }
          />
        ) : upcoming.isSuccess ? (
          <EmptyState
            title={t("patient.noVisits")}
            body={tr("Выберите услугу, врача и время — запись сохранится в МИС клиники.")}
          />
        ) : null}
        <Button title={t("patient.book")} onPress={() => router.push("/book")} />
        <Button
          variant="secondary"
          title={tr("Подобрать время")}
          onPress={() => router.push("/booking-assistant")}
        />
      </View>

      <ListGroup>
        <ListRow
          title={unread ? tr("Уведомления · {{unread}} новых", { unread }) : tr("Уведомления")}
          detail={tr("Записи, переносы, отмены, результаты приёмов")}
          tone={unread ? "primary" : "ink"}
          onPress={() => router.push("/notifications")}
        />
        <ListRow
          title={t("patient.myAppointments")}
          detail={list.length ? tr("Предстоящих: {{length}}", { length: list.length }) : undefined}
          onPress={() => router.push("/appointments")}
        />
        <ListRow
          title={t("patient.tabs.records")}
          detail={tr("Приёмы и заключения врачей")}
          onPress={() => router.push("/records")}
        />
        <ListRow
          title={tr("Пояснить анализ")}
          detail={tr("Учебные примеры без медицинских данных")}
          onPress={() => router.push("/lab-assistant")}
        />
        <ListRow
          title={t("profile.payments")}
          detail={tr("Отдельно по каждой клинике")}
          onPress={() => router.push("/payments")}
        />
      </ListGroup>
    </Screen>
  );
}

const styles = StyleSheet.create({ section: { gap: space.sm } });
