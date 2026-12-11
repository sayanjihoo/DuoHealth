import { addDaysToMyDocDate, todayInMyDoc } from "@mydoc/shared";
import { useJoinWaitlist, useWaitlist } from "@/api/inbox";
import { usePushOnThisPhone } from "@/api/notifications";
import { formatDay } from "@/lib/format";
import { Button } from "./Button";
import { Notice } from "./Pieces";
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
}) {
  const join = useJoinWaitlist();
  const list = useWaitlist();
  const existing = list.data?.subscriptions.find(
    (s) =>
      s.status === "active" &&
      s.clinicId === props.clinicId &&
      s.doctor.id === props.doctorId &&
      (!props.dateRange ||
        (s.branchId === props.branchId &&
          s.dateFrom === props.dateRange.from &&
          s.dateTo === props.dateRange.to)) &&
      (props.appointmentId ? s.appointmentId === props.appointmentId : s.appointmentId === null),
  );

  if (existing || join.isSuccess) {
    const until = existing?.dateTo ?? join.data?.subscription.dateTo;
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
        <PushOffer />
      </>
    );
  }

  const today = todayInMyDoc();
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
        onPress={() =>
          join.mutate({
            clinicId: props.clinicId,
            branchId: props.branchId,
            doctorId: props.doctorId,
            serviceIds: props.serviceIds,
            dateFrom: props.dateRange?.from ?? today,
            dateTo:
              props.appointmentDay ?? props.dateRange?.to ?? addDaysToMyDocDate(today, WAIT_DAYS),
            ...(props.appointmentId ? { appointmentId: props.appointmentId } : {}),
          })
        }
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
