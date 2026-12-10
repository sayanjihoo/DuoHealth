import { StyleSheet, View } from "react-native";
import type { WaitlistSubscriptionDto } from "@mydoc/shared";
import { useLeaveWaitlist, useWaitlist } from "@/api/inbox";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDay } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";

const STATUS: Record<
  WaitlistSubscriptionDto["status"],
  { label: string; tone: "info" | "success" | "neutral" }
> = {
  active: { label: "Ждём", tone: "info" },
  fulfilled: { label: "Записаны", tone: "success" },
  cancelled: { label: "Отменено", tone: "neutral" },
  expired: { label: "Истекло", tone: "neutral" },
};

/** The patient's waitlist: what we are waiting for, offers sent, leave. */
export default function WaitlistScreen() {
  const query = useWaitlist();
  const leave = useLeaveWaitlist();
  const { accentOf } = useActiveClinic("records");
  const subs = query.data?.subscriptions ?? [];

  return (
    <Screen topInset={false} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <AppText variant="body" tone="muted">
        Когда в клинике освобождается подходящее время, мы присылаем уведомление. Время не
        бронируется: кто первым записался, тот и получил.
      </AppText>
      {query.isLoading ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.isSuccess && subs.length === 0 ? (
        <EmptyState
          title="Вы ничего не ждёте"
          body="Нажмите «Хочу раньше» в своей записи или «Нет удобного времени» при записи к врачу."
        />
      ) : null}
      <View style={styles.list}>
        {subs.map((s) => (
          <Card key={s.id} accent={accentOf(s.clinicId)}>
            <View style={styles.head}>
              <AppText variant="bodyStrong" style={styles.flex}>
                {s.doctor.name}
              </AppText>
              <StatusChip label={STATUS[s.status].label} tone={STATUS[s.status].tone} />
            </View>
            <AppText variant="caption" tone="muted">
              {[s.doctor.position, s.services.join(", "), s.clinicName].filter(Boolean).join(" · ")}
            </AppText>
            <AppText variant="body">
              {s.appointmentStart
                ? `Раньше, чем ${formatDay(s.appointmentStart.slice(0, 10))}, ${s.appointmentStart.slice(11)}`
                : s.dateFrom === s.dateTo
                  ? `На ${formatDay(s.dateFrom)}`
                  : `С ${formatDay(s.dateFrom)} по ${formatDay(s.dateTo)}`}
            </AppText>
            {s.offers.length ? (
              <AppText variant="caption" tone="muted">
                Предложений: {s.offers.length}
                {s.offers[0]
                  ? ` · последнее ${formatDay(s.offers[0].day)}, ${s.offers[0].time}`
                  : ""}
              </AppText>
            ) : null}
            {s.status === "active" ? (
              <Button
                title="Больше не ждать"
                variant="quiet"
                loading={leave.isPending && leave.variables === s.id}
                onPress={() => leave.mutate(s.id)}
              />
            ) : null}
          </Card>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm },
  flex: { flex: 1 },
});
