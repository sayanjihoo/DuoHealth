import { addDaysToMyDocDate, todayInMyDoc, type WaitlistPreferences } from "@mydoc/shared";
import { useRouter } from "expo-router";
import { useJoinWaitlist, useWaitlist } from "@/api/inbox";
import { usePushOnThisPhone } from "@/api/notifications";
import { formatDay } from "@/lib/format";
import { formatWaitlistConditions } from "@/lib/waitlist";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { Card, Notice } from "./Pieces";
import { ErrorState } from "./States";
import { tr } from "@/i18n/tr";

const WAIT_DAYS = 14;

/**
 * «Нет удобного времени» (no appointmentId) or «Хочу раньше» (with the patient's visit). The
 * server watches MyDoc's change feed and sends an offer when fitting time frees up.
 */
export function WaitlistJoin(props: {
  clinicId: string;
  branchId: number;
  doctorId: number;
  serviceIds: number[];
  appointmentId?: number;
  /** day of the visit to move — the end of the waiting period */
  appointmentDay?: string;
  dateRange?: { from: string; to: string };
  preferences?: WaitlistPreferences;
  summary?: string;
}) {
  const join = useJoinWaitlist();
  const list = useWaitlist();
  const router = useRouter();
  const existing = list.data?.subscriptions.find(
    (s) =>
      s.status === "active" &&
      s.clinicId === props.clinicId &&
      s.doctor.id === props.doctorId &&
      (props.appointmentId ? s.appointmentId === props.appointmentId : s.appointmentId === null),
  );

  if (
    existing &&
    props.dateRange &&
    props.summary &&
    (existing.branchId !== props.branchId ||
      existing.dateFrom !== props.dateRange.from ||
      existing.dateTo !== props.dateRange.to ||
      (existing.serviceIds &&
        [...existing.serviceIds].sort().join(",") !== [...props.serviceIds].sort().join(",")) ||
      formatWaitlistConditions(existing.dateFrom, existing.dateTo, existing.preferences) !==
        formatWaitlistConditions(props.dateRange.from, props.dateRange.to, props.preferences))
  ) {
    return (
      <Card>
        <AppText variant="body">
          {tr(
            "У этого врача уже есть ваша подписка. Проверьте сохранённые условия перед новой подпиской.",
          )}
        </AppText>
        <Button
          title={tr("Открыть лист ожидания")}
          variant="secondary"
          onPress={() => router.push("/waitlist")}
        />
      </Card>
    );
  }

  if (existing || join.isSuccess) {
    const saved = existing ?? join.data?.subscription;
    const until = saved?.dateTo;
    return (
      <>
        <Notice
          tone="success"
          icon="notifications-outline"
          title={tr("Вы в листе ожидания")}
          body={
            props.appointmentId
              ? tr(
                  "Пришлём уведомление, если освободится время раньше вашей записи. Кто первым запишется, тот и получит время.",
                )
              : until
                ? tr(
                    "Пришлём уведомление, если освободится время до {{date}}. Кто первым запишется, тот и получит время.",
                    { date: formatDay(until) },
                  )
                : tr(
                    "Пришлём уведомление, если освободится время. Кто первым запишется, тот и получит время.",
                  )
          }
        />
        {saved && props.summary ? (
          <AppText variant="caption">
            {formatWaitlistConditions(saved.dateFrom, saved.dateTo, saved.preferences)}
          </AppText>
        ) : null}
        <PushOffer />
      </>
    );
  }

  const today = todayInMyDoc();
  const subscribe = () =>
    join.mutate({
      clinicId: props.clinicId,
      branchId: props.branchId,
      doctorId: props.doctorId,
      serviceIds: props.serviceIds,
      dateFrom: props.dateRange?.from ?? today,
      dateTo: props.appointmentDay ?? props.dateRange?.to ?? addDaysToMyDocDate(today, WAIT_DAYS),
      ...(props.appointmentId ? { appointmentId: props.appointmentId } : {}),
      ...(props.preferences ? { preferences: props.preferences } : {}),
    });
  if (props.summary && props.dateRange) {
    return (
      <Card>
        <AppText variant="title3">{tr("Лист ожидания")}</AppText>
        <AppText variant="bodyStrong">{props.summary}</AppText>
        <AppText variant="body">
          {formatWaitlistConditions(props.dateRange.from, props.dateRange.to, props.preferences)}
        </AppText>
        <AppText variant="caption" tone="muted">
          {tr("Предложение не резервирует время. Его нужно подтвердить.")}
        </AppText>
        {join.error ? <ErrorState error={join.error} /> : null}
        <Button title={tr("Встать в лист ожидания")} loading={join.isPending} onPress={subscribe} />
      </Card>
    );
  }
  return (
    <>
      {join.error ? <ErrorState error={join.error} /> : null}
      <Button
        title={
          props.appointmentId
            ? tr("Хочу раньше")
            : tr("Нет удобного времени? Встать в лист ожидания")
        }
        hint={
          props.appointmentId
            ? tr("Сообщим, если у врача освободится более раннее время")
            : props.dateRange
              ? tr("Сообщим, если освободится время с {{from}} по {{to}}", {
                  from: formatDay(props.dateRange.from),
                  to: formatDay(props.dateRange.to),
                })
              : tr("Сообщим, если освободится время в ближайшие {{WAIT_DAYS}} дней", { WAIT_DAYS })
        }
        variant="secondary"
        loading={join.isPending}
        onPress={subscribe}
      />
    </>
  );
}

/** Freed time goes fast: offer push right where it matters, if this phone does not get it yet. */
function PushOffer() {
  const push = usePushOnThisPhone();
  const kind = push.permission?.kind;
  if (push.active || !push.serverEnabled || !kind || kind === "unsupported" || kind === "denied") {
    return null;
  }
  return (
    <>
      {push.enable.error ? <ErrorState error={push.enable.error} /> : null}
      <Button
        title={tr("Сообщить push-уведомлением")}
        hint={tr("Предложение придёт, даже если приложение закрыто")}
        variant="secondary"
        loading={push.enable.isPending}
        onPress={() => push.enable.mutate()}
      />
    </>
  );
}
