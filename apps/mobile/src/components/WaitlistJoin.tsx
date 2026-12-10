import { addDaysToMyDocDate, todayInMyDoc } from "@mydoc/shared";
import { useJoinWaitlist, useWaitlist } from "@/api/inbox";
import { usePushOnThisPhone } from "@/api/notifications";
import { formatDay } from "@/lib/format";
import { Button } from "./Button";
import { Notice } from "./Pieces";
import { ErrorState } from "./States";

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
}) {
  const join = useJoinWaitlist();
  const list = useWaitlist();
  const existing = list.data?.subscriptions.find(
    (s) =>
      s.status === "active" &&
      s.clinicId === props.clinicId &&
      s.doctor.id === props.doctorId &&
      (props.appointmentId ? s.appointmentId === props.appointmentId : s.appointmentId === null),
  );

  if (existing || join.isSuccess) {
    const until = existing?.dateTo ?? join.data?.subscription.dateTo;
    return (
      <>
        <Notice
          tone="success"
          icon="notifications-outline"
          title="Вы в листе ожидания"
          body={`Пришлём уведомление, если освободится время${props.appointmentId ? " раньше вашей записи" : until ? ` до ${formatDay(until)}` : ""}. Кто первым запишется, тот и получит время.`}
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
        title={props.appointmentId ? "Хочу раньше" : "Нет удобного времени? Встать в лист ожидания"}
        hint={
          props.appointmentId
            ? "Сообщим, если у врача освободится более раннее время"
            : `Сообщим, если освободится время в ближайшие ${WAIT_DAYS} дней`
        }
        variant="secondary"
        loading={join.isPending}
        onPress={() =>
          join.mutate({
            clinicId: props.clinicId,
            branchId: props.branchId,
            doctorId: props.doctorId,
            serviceIds: props.serviceIds,
            dateFrom: today,
            dateTo: props.appointmentDay ?? addDaysToMyDocDate(today, WAIT_DAYS),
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
        title="Сообщить push-уведомлением"
        hint="Предложение придёт, даже если приложение закрыто"
        variant="secondary"
        loading={push.enable.isPending}
        onPress={() => push.enable.mutate()}
      />
    </>
  );
}
