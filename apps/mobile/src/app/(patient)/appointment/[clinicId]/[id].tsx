import { useState } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppointments, useCancelAppointment } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, Chip, InfoRow, Notice, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { WaitlistJoin } from "@/components/WaitlistJoin";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDayLong, formatMoney, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";

const REASONS = ["Планы изменились", "Плохо себя чувствую", "Записался по ошибке", "Другое"];

/** One visit: details, address, and — while clinic rules allow — reschedule and cancel (ТЗ 4.3). */
export default function AppointmentDetails() {
  const router = useRouter();
  const params = useLocalSearchParams<{ clinicId: string; id: string; scope?: string }>();
  const scope = params.scope === "past" ? "past" : "upcoming";
  const query = useAppointments(scope);
  const { accentOf } = useActiveClinic("records");
  const a = query.data?.appointments.find(
    (x) => x.place.clinicId === params.clinicId && String(x.id) === params.id,
  );
  const cancel = useCancelAppointment(params.clinicId, Number(params.id));
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState<string | null>(null);

  if (query.isLoading)
    return (
      <Screen topInset={false}>
        <LoadingState />
      </Screen>
    );
  if (query.error) {
    return (
      <Screen topInset={false}>
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </Screen>
    );
  }
  const shown = cancel.data?.appointment ?? a;
  if (!shown) {
    return (
      <Screen topInset={false}>
        <EmptyState
          title="Запись не найдена"
          body="Возможно, её изменили в клинике. Обновите список записей."
          action={{ title: "К моим записям", onPress: () => router.back() }}
        />
      </Screen>
    );
  }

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
        <StatusChip label={STATUS_LABEL[shown.status]} tone={STATUS_TONE[shown.status]} />
        <AppText variant="time">{shown.timeFrom}</AppText>
        <AppText variant="title3">
          {formatDayLong(shown.day)}, до {shown.timeTo}
        </AppText>
        <View style={styles.rows}>
          <InfoRow
            label="Врач"
            value={`${shown.doctor.name}${shown.doctor.position ? `, ${shown.doctor.position}` : ""}`}
          />
          <InfoRow label="Услуга" value={shown.services.map((s) => s.name).join(", ")} />
          <InfoRow label="Клиника" value={shown.place.clinicName} />
          <InfoRow label="Филиал" value={shown.place.branchName} />
          {address ? <InfoRow label="Адрес" value={address} /> : null}
          <InfoRow label="Стоимость" value={formatMoney(shown.totalCost)} strong />
        </View>
        {address ? <Button title="Как добраться" variant="quiet" onPress={openMap} /> : null}
      </Card>

      {shown.place.source === "mock" ? (
        <Notice title="Демо-клиника" body="Данные из демо-МИС (заглушка API MyDoc)." />
      ) : null}

      {shown.status === "prepaid" && shown.canCancel ? (
        <Notice
          tone="warning"
          title="По записи внесена предоплата"
          body="При отмене деньги возвращает клиника по своим правилам."
        />
      ) : null}

      {cancel.error ? <ErrorState error={cancel.error} /> : null}

      {shown.canReschedule ? (
        <Button
          title="Перенести"
          variant="secondary"
          onPress={() =>
            router.push({
              pathname: "/reschedule/[clinicId]/[id]",
              params: { clinicId: shown.place.clinicId, id: String(shown.id) },
            })
          }
        />
      ) : null}

      {shown.canReschedule && shown.status !== "cancelled" ? (
        <WaitlistJoin
          clinicId={shown.place.clinicId}
          branchId={shown.place.branchId}
          doctorId={shown.doctor.id}
          serviceIds={shown.services.map((s) => s.id)}
          appointmentId={shown.id}
          appointmentDay={shown.day}
        />
      ) : null}

      {shown.canCancel && !confirming ? (
        <Button title="Отменить запись" variant="danger" onPress={() => setConfirming(true)} />
      ) : null}

      {confirming && shown.status !== "cancelled" ? (
        <Card>
          <AppText variant="title3">Отменить запись?</AppText>
          <AppText variant="body" tone="muted">
            Время освободится, и на него сможет записаться другой пациент. Причина — по желанию.
          </AppText>
          <View style={styles.reasons}>
            {REASONS.map((r) => (
              <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />
            ))}
          </View>
          <Button
            title="Да, отменить"
            variant="danger"
            loading={cancel.isPending}
            onPress={() => cancel.mutate(reason ?? undefined)}
          />
          <Button title="Не отменять" variant="quiet" onPress={() => setConfirming(false)} />
        </Card>
      ) : null}

      {shown.status === "cancelled" ? (
        <Notice
          tone="success"
          icon="checkmark-circle-outline"
          title="Запись отменена"
          body="Отмена сохранена в МИС клиники."
        />
      ) : null}

      {!shown.canCancel && ["waiting", "confirmed", "prepaid"].includes(shown.status) ? (
        <AppText variant="caption" tone="muted">
          До приёма меньше 2 часов — отменить или перенести запись можно по телефону клиники.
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
