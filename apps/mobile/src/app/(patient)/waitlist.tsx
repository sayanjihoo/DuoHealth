import { StyleSheet, View } from "react-native";
import type { WaitlistSubscriptionDto } from "@mydoc/shared";
import { useLeaveWaitlist, useWaitlist } from "@/api/inbox";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDay } from "@/lib/format";
import { formatWaitlistConditions } from "@/lib/waitlist";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";
import { N_, tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

const STATUS: Record<
  WaitlistSubscriptionDto["status"],
  { label: string; tone: "info" | "success" | "neutral" }
> = {
  active: { label: N_("Ждём"), tone: "info" },
  fulfilled: { label: N_("Записаны"), tone: "success" },
  cancelled: { label: N_("Отменено"), tone: "neutral" },
  expired: { label: N_("Истекло"), tone: "neutral" },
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
        {tr(
          "Когда в клинике освобождается подходящее время, мы присылаем уведомление. Время не бронируется: кто первым записался, тот и получил.",
        )}
      </AppText>
      {awaitingData(query) ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.isSuccess && subs.length === 0 ? (
        <EmptyState
          title={tr("Вы ничего не ждёте")}
          body={tr(
            "Нажмите «Хочу раньше» в своей записи или «Нет удобного времени» при записи к врачу.",
          )}
        />
      ) : null}
      <View style={styles.list}>
        {subs.map((s) => (
          <Card key={s.id} accent={accentOf(s.clinicId)}>
            <View style={styles.head}>
              <AppText variant="bodyStrong" style={styles.flex}>
                {s.doctor.name}
              </AppText>
              <StatusChip label={tr(STATUS[s.status].label)} tone={STATUS[s.status].tone} />
            </View>
            <AppText variant="caption" tone="muted">
              {[s.services.join(", "), s.clinicName, s.branchName].filter(Boolean).join(" · ")}
            </AppText>
            <AppText variant="body">
              {s.appointmentStart
                ? tr("Раньше, чем {{v0}}, {{v1}}", {
                    v0: formatDay(s.appointmentStart.slice(0, 10)),
                    v1: s.appointmentStart.slice(11),
                  })
                : formatWaitlistConditions(s.dateFrom, s.dateTo, s.preferences)}
            </AppText>
            {s.appointmentStart && s.preferences ? (
              <AppText variant="caption">
                {formatWaitlistConditions(s.dateFrom, s.dateTo, s.preferences)}
              </AppText>
            ) : null}
            {s.offers.length ? (
              <AppText variant="caption" tone="muted">
                {tr("Предложений:")} {s.offers.length}
                {s.offers[0]
                  ? tr(" · последнее {{v0}}, {{time}}", {
                      v0: formatDay(s.offers[0].day),
                      time: s.offers[0].time,
                    })
                  : ""}
              </AppText>
            ) : null}
            {s.status === "active" ? (
              <Button
                title={tr("Больше не ждать")}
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
