import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useAppointments } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { AppointmentCard } from "@/components/AppointmentCard";
import { Button } from "@/components/Button";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { ListGroup, ListRow } from "@/components/ListRow";
import { SectionTitle } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { useActiveClinic } from "@/state/useActiveClinic";
import { useSession } from "@/state/session";
import { space } from "@/theme/tokens";

export default function PatientHome() {
  const { t } = useTranslation();
  const router = useRouter();
  const me = useSession((s) => s.me);
  const { query, clinics, accentOf } = useActiveClinic("records");
  const upcoming = useAppointments("upcoming");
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

      <View style={styles.section}>
        <SectionTitle>{t("patient.nextVisit")}</SectionTitle>
        {upcoming.isLoading ? <LoadingState /> : null}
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
            body="Выберите услугу, врача и время — запись сохранится в МИС клиники."
          />
        ) : null}
        <Button title={t("patient.book")} onPress={() => router.push("/book")} />
      </View>

      <ListGroup>
        <ListRow
          title={t("patient.myAppointments")}
          detail={list.length ? `Предстоящих: ${list.length}` : undefined}
          onPress={() => router.push("/appointments")}
        />
        <ListRow
          title={t("patient.tabs.records")}
          detail="Приёмы и заключения врачей"
          onPress={() => router.push("/records")}
        />
        <ListRow
          title={t("profile.payments")}
          detail="Отдельно по каждой клинике"
          onPress={() => router.push("/payments")}
        />
      </ListGroup>
    </Screen>
  );
}

const styles = StyleSheet.create({ section: { gap: space.sm } });
