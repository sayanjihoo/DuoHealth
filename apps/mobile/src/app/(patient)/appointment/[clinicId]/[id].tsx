import { useRef, useState } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { myDocDayTimeToDate } from "@mydoc/shared";
import { useAppointment, useCancelAppointment, useConfirmAttendance } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { AppointmentPreparation } from "@/components/AppointmentPreparation";
import { Button } from "@/components/Button";
import { Card, Chip, InfoRow, Notice, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { AfterVisit } from "@/components/AfterVisit";
import { WaitlistJoin } from "@/components/WaitlistJoin";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDayLong, formatMoney, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";
import { N_, tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/** Sent to the MIS as written here (the registry reads Russian); shown translated. */
const REASONS = [
  N_("Планы изменились"),
  N_("Плохо себя чувствую"),
  N_("Записался по ошибке"),
  N_("Другое"),
];

/**
 * One visit: details, address, and — while clinic rules allow — reschedule and cancel (ТЗ 4.3);
 * a past one also leads to its protocol and documents (ТЗ 4.4). «Готовы результаты приёма»
 * (`results=1`) opens here too: the doctor may finish the protocol while the visit still counts
 * as upcoming. Fetch the visit directly by its clinic and appointment ID.
 */
export default function AppointmentDetails() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    clinicId: string;
    id: string;
    scope?: string;
    results?: string;
  }>();
  const wantResults = params.results === "1";
  const id = Number(params.id);
  const query = useAppointment(params.clinicId, id);
  const { accentOf } = useActiveClinic("records");
  const cancel = useCancelAppointment(params.clinicId, id);
  const attendance = useConfirmAttendance(params.clinicId, id);
  const confirmingAttendance = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState<string | null>(null);

  if (awaitingData(query))
    return (
      <Screen topInset={false}>
        <LoadingState />
      </Screen>
    );
  if (query.error && !query.data) {
    return (
      <Screen topInset={false}>
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </Screen>
    );
  }
  const shown = cancel.data?.appointment ?? query.data?.appointment;
  if (!shown) {
    return (
      <Screen topInset={false}>
        <EmptyState
          title={tr("Запись не найдена")}
          body={tr("Возможно, её изменили в клинике. Обновите список записей.")}
          action={{ title: tr("К моим записям"), onPress: () => router.back() }}
        />
      </Screen>
    );
  }

  const ended =
    myDocDayTimeToDate(shown.day, shown.timeTo === "24:00" ? "23:59" : shown.timeTo).getTime() <=
    Date.now();
  const showAfterVisit =
    (ended || wantResults || shown.status === "came") &&
    shown.status !== "cancelled" &&
    shown.status !== "noShow";
  const accent = accentOf(shown.place.clinicId);
  const address = shown.place.branchAddress;
  const openMap = () => {
    if (!address) return;
    const q = encodeURIComponent(address);
    const url = Platform.OS === "ios" ? `maps:0,0?q=${q}` : `https://maps.google.com/?q=${q}`;
    void Linking.openURL(url);
  };

  return (
    <Screen topInset={false}>
      <View style={[styles.band, { backgroundColor: accent }]}>
        <AppText variant="caption" tone="onPrimary">
          {shown.place.clinicName} · {shown.place.branchName}
        </AppText>
      </View>

      <Card>
        <StatusChip label={tr(STATUS_LABEL[shown.status])} tone={STATUS_TONE[shown.status]} />
        <AppText variant="time">{shown.timeFrom}</AppText>
        <AppText variant="title3">
          {tr("{{v0}}, до {{timeTo}}", { v0: formatDayLong(shown.day), timeTo: shown.timeTo })}
        </AppText>
        <View style={styles.rows}>
          <InfoRow
            label={tr("Врач")}
            value={`${shown.doctor.name}${shown.doctor.position ? `, ${shown.doctor.position}` : ""}`}
          />
          <InfoRow label={tr("Услуга")} value={shown.services.map((s) => s.name).join(", ")} />
          <InfoRow label={tr("Клиника")} value={shown.place.clinicName} />
          <InfoRow label={tr("Филиал")} value={shown.place.branchName} />
          {address ? <InfoRow label={tr("Адрес")} value={address} /> : null}
          <InfoRow label={tr("Стоимость")} value={formatMoney(shown.totalCost)} strong />
        </View>
        {address ? <Button title={tr("Как добраться")} variant="quiet" onPress={openMap} /> : null}
      </Card>

      {!showAfterVisit ? <AppointmentPreparation appointment={shown} /> : null}

      {shown.place.source === "mock" ? (
        <Notice title={tr("Демо-клиника")} body={tr("Данные из демо-МИС (заглушка API MyDoc).")} />
      ) : null}

      {showAfterVisit ? <AfterVisit appointment={shown} /> : null}

      {!showAfterVisit && shown.attendance?.confirmed ? (
        <Notice
          tone="success"
          title={tr("Вы подтвердили визит")}
          body={tr("Подтверждение сохранено в DuoHealth.")}
        />
      ) : !showAfterVisit && shown.attendance ? (
        <Button
          title={tr("Приду")}
          loading={attendance.isPending}
          onPress={() => {
            if (confirmingAttendance.current || !shown.attendance) return;
            confirmingAttendance.current = true;
            attendance.mutate(shown.attendance.revision, {
              onSettled: () => {
                confirmingAttendance.current = false;
              },
            });
          }}
        />
      ) : null}
      {attendance.error ? <ErrorState error={attendance.error} /> : null}

      {shown.status === "prepaid" && shown.canCancel ? (
        <Notice
          tone="warning"
          title={tr("По записи внесена предоплата")}
          body={tr("При отмене деньги возвращает клиника по своим правилам.")}
        />
      ) : null}

      {cancel.error ? <ErrorState error={cancel.error} /> : null}

      {!showAfterVisit && shown.canReschedule ? (
        <Button
          title={tr("Перенести")}
          variant="secondary"
          onPress={() =>
            router.push({
              pathname: "/reschedule/[clinicId]/[id]",
              params: { clinicId: shown.place.clinicId, id: String(shown.id) },
            })
          }
        />
      ) : null}

      {!showAfterVisit && shown.canReschedule && shown.status !== "cancelled" ? (
        <WaitlistJoin
          clinicId={shown.place.clinicId}
          branchId={shown.place.branchId}
          doctorId={shown.doctor.id}
          serviceIds={shown.services.map((s) => s.id)}
          appointmentId={shown.id}
          appointmentDay={shown.day}
        />
      ) : null}

      {!showAfterVisit && shown.canCancel && !confirming ? (
        <Button
          title={tr("Отменить запись")}
          variant="danger"
          onPress={() => setConfirming(true)}
        />
      ) : null}

      {confirming && shown.status !== "cancelled" ? (
        <Card>
          <AppText variant="title3">{tr("Отменить запись?")}</AppText>
          <AppText variant="body" tone="muted">
            {tr(
              "Время освободится, и на него сможет записаться другой пациент. Причина — по желанию.",
            )}
          </AppText>
          <View style={styles.reasons}>
            {REASONS.map((r) => (
              <Chip key={r} label={tr(r)} selected={reason === r} onPress={() => setReason(r)} />
            ))}
          </View>
          <Button
            title={tr("Да, отменить")}
            variant="danger"
            loading={cancel.isPending}
            onPress={() => cancel.mutate(reason ?? undefined)}
          />
          <Button title={tr("Не отменять")} variant="quiet" onPress={() => setConfirming(false)} />
        </Card>
      ) : null}

      {shown.status === "cancelled" ? (
        <Notice
          tone="success"
          icon="checkmark-circle-outline"
          title={tr("Запись отменена")}
          body={tr("Отмена сохранена в МИС клиники.")}
        />
      ) : null}

      {!shown.canCancel && ["waiting", "confirmed", "prepaid"].includes(shown.status) ? (
        <AppText variant="caption" tone="muted">
          {tr(
            "До приёма меньше 2 часов — отменить или перенести запись можно по телефону клиники.",
          )}
        </AppText>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  band: { borderRadius: 10, paddingHorizontal: space.md, paddingVertical: space.sm },
  rows: { marginTop: space.sm, gap: space.xxs },
  reasons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
