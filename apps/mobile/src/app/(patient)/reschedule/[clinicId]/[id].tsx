import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppointment, useRescheduleAppointment } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, Notice } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { SlotPicker } from "@/components/SlotPicker";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { isApiError } from "@/lib/api";
import { formatDayLong } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/** Same doctor and services, new day and time (PATCH /appointments/{id}). */
export default function Reschedule() {
  const router = useRouter();
  const params = useLocalSearchParams<{ clinicId: string; id: string }>();
  const id = Number(params.id);
  const query = useAppointment(params.clinicId, id);
  const { accentOf } = useActiveClinic("records");
  const a = query.data?.appointment;
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const move = useRescheduleAppointment(params.clinicId, id);
  const submitting = useRef(false);

  if (awaitingData(query)) {
    return (
      <Screen topInset={false}>
        <LoadingState />
      </Screen>
    );
  }
  if (!a) {
    return (
      <Screen topInset={false}>
        {query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <EmptyState
            title={tr("Запись не найдена")}
            action={{ title: tr("Назад"), onPress: () => router.back() }}
          />
        )}
      </Screen>
    );
  }

  if (move.isSuccess) {
    const moved = move.data.appointment;
    return (
      <Screen topInset={false}>
        <Notice
          tone="success"
          icon="checkmark-circle-outline"
          title={tr("Запись перенесена")}
          body={tr("Теперь: {{v0}}, {{timeFrom}}. Изменение сохранено в МИС клиники.", {
            v0: formatDayLong(moved.day),
            timeFrom: moved.timeFrom,
          })}
        />
        <Button title={tr("Готово")} onPress={() => router.back()} />
      </Screen>
    );
  }

  const slotGone = isApiError(move.error) && ["SLOT_TAKEN", "NO_WINDOW"].includes(move.error.code);

  return (
    <Screen topInset={false}>
      <Card accent={accentOf(a.place.clinicId)}>
        <AppText variant="caption" tone="muted">
          {tr("Сейчас")}
        </AppText>
        <AppText variant="bodyStrong">
          {formatDayLong(a.day)}, {a.timeFrom}
        </AppText>
        <AppText variant="caption" tone="muted">
          {a.doctor.name} · {a.services.map((s) => s.name).join(", ")}
        </AppText>
      </Card>

      <AppText variant="title3">{tr("Новое время")}</AppText>
      <SlotPicker
        clinicId={a.place.clinicId}
        branchId={a.place.branchId}
        serviceIds={a.services.map((s) => s.id)}
        doctorId={a.doctor.id}
        day={day}
        time={time}
        accent={accentOf(a.place.clinicId)}
        onDay={(d) => {
          setDay(d);
          setTime(null);
          move.reset();
        }}
        onTime={(t) => {
          setTime(t);
          move.reset();
        }}
      />

      {move.error ? <ErrorState error={move.error} /> : null}

      <View style={styles.footer}>
        <Button
          title={time && day ? tr("Перенести на {{time}}", { time }) : tr("Выберите время")}
          disabled={!time || !day || slotGone}
          loading={move.isPending}
          onPress={() => {
            if (!day || !time || submitting.current) return;
            submitting.current = true;
            move.mutate(
              { day, time },
              {
                onSettled: () => {
                  submitting.current = false;
                },
              },
            );
          }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ footer: { gap: space.sm } });
