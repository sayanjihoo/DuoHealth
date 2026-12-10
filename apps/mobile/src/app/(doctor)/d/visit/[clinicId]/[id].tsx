import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useDoctorAppointment, useSetVisitStatus } from "@/api/doctor";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, InfoRow, Notice, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { ErrorState, LoadingState } from "@/components/States";
import { formatDayLong, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/** One visit in the doctor's schedule: patient, mark «пришёл/не пришёл», card, protocol. */
export default function DoctorVisit() {
  const router = useRouter();
  const params = useLocalSearchParams<{ clinicId: string; id: string }>();
  const id = Number(params.id);
  const query = useDoctorAppointment(params.clinicId, id);
  const setStatus = useSetVisitStatus(params.clinicId, id);
  const { accentOf } = useActiveClinic("records");
  const a = query.data?.appointment;

  return (
    <Screen topInset={false} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {awaitingData(query) ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {a ? (
        <>
          <Card accent={accentOf(a.place.clinicId)}>
            <View style={styles.top}>
              <AppText variant="time">{a.timeFrom}</AppText>
              <StatusChip label={tr(STATUS_LABEL[a.status])} tone={STATUS_TONE[a.status]} />
            </View>
            <AppText variant="title3">
              {tr("{{v0}}, до {{timeTo}} · {{durationMin}} мин", {
                v0: formatDayLong(a.day),
                timeTo: a.timeTo,
                durationMin: a.durationMin,
              })}
            </AppText>
            <View style={styles.rows}>
              <InfoRow
                label={tr("Пациент")}
                value={`${a.patient.name}${a.patient.age !== null ? tr(", {{age}} лет", { age: a.patient.age }) : ""}`}
                strong
              />
              <InfoRow label={tr("Услуга")} value={a.services.map((s) => s.name).join(", ")} />
              <InfoRow
                label={tr("Клиника")}
                value={`${a.place.clinicName}, ${a.place.branchName}`}
              />
              {a.comment ? <InfoRow label={tr("Комментарий")} value={a.comment} /> : null}
              {a.fromApp ? (
                <InfoRow label={tr("Источник")} value={tr("Запись из мобильного приложения")} />
              ) : null}
            </View>
          </Card>

          {a.actions.setStatus ? (
            <View style={styles.actions}>
              {a.status !== "came" ? (
                <Button
                  title={tr("Пациент пришёл")}
                  loading={setStatus.isPending && setStatus.variables === "came"}
                  onPress={() => setStatus.mutate("came")}
                />
              ) : null}
              {a.status !== "noShow" && a.status !== "came" ? (
                <Button
                  title={tr("Не пришёл")}
                  variant="secondary"
                  loading={setStatus.isPending && setStatus.variables === "noShow"}
                  onPress={() => setStatus.mutate("noShow")}
                />
              ) : null}
              {a.status === "came" || a.status === "noShow" ? (
                <Button
                  title={tr("Вернуть «Ожидает приёма»")}
                  variant="quiet"
                  onPress={() => setStatus.mutate("waiting")}
                />
              ) : null}
            </View>
          ) : null}
          {setStatus.error ? <ErrorState error={setStatus.error} /> : null}

          <Button
            title={tr("Карточка и история пациента")}
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: "/d/patient/[clinicId]/[id]",
                params: { clinicId: a.place.clinicId, id: String(a.patient.id) },
              })
            }
          />
          {a.actions.protocol !== "unavailable" ? (
            <Button
              title={
                a.actions.protocol === "edit" ? tr("Протокол приёма") : tr("Посмотреть протокол")
              }
              onPress={() =>
                router.push({
                  pathname: "/d/protocol/[clinicId]/[id]",
                  params: { clinicId: a.place.clinicId, id: String(a.id) },
                })
              }
            />
          ) : (
            <Notice
              icon="construct-outline"
              title={tr("Протоколы — в десктопе МИС")}
              body={tr("В API MyDoc пока нет методов шаблонов и сохранения протокола.")}
            />
          )}

          {a.actions.documents !== "unavailable" ? (
            <Button
              title={tr("Справки и документы")}
              variant="secondary"
              onPress={() =>
                router.push({
                  pathname: "/d/documents/[clinicId]/[id]",
                  params: { clinicId: a.place.clinicId, id: String(a.id) },
                })
              }
            />
          ) : null}

          {a.place.source === "mock" ? (
            <Notice
              title={tr("Демо-клиника")}
              body={tr(
                "Статус приёма, протокол и документы сохраняются в демо-МИС через предлагаемые методы API.",
              )}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  rows: { marginTop: space.sm, gap: space.xxs },
  actions: { gap: space.sm },
});
