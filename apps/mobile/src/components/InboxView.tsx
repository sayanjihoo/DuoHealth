import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import {
  formatMyDocDateTime,
  myDocDayTimeToDate,
  type InboxItemDto,
  type MobileInboxItemDto,
} from "@mydoc/shared";
import { useAcceptOffer, useInbox, useMarkInboxRead } from "@/api/inbox";
import { useAppointments } from "@/api/patient";
import { isApiError } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { useSession } from "@/state/session";
import { colors, space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { Card, Notice } from "./Pieces";
import { Screen } from "./Screen";
import { EmptyState, ErrorState, LoadingState } from "./States";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

const ICON: Record<InboxItemDto["kind"], React.ComponentProps<typeof Ionicons>["name"]> = {
  "appointment.created": "calendar-outline",
  "appointment.updated": "swap-horizontal-outline",
  "appointment.cancelled": "close-circle-outline",
  "waitlist.offer": "flash-outline",
  "visit.results": "document-text-outline",
};

/** «Готовы результаты приёма» opens the visit with its protocol and documents (ТЗ 4.4, 4.11). */
export function visitResultsHref(item: Pick<InboxItemDto, "clinicId" | "appointmentId">): Href {
  return {
    pathname: "/appointment/[clinicId]/[id]",
    params: {
      clinicId: item.clinicId,
      id: String(item.appointmentId),
      scope: "past",
      results: "1",
    },
  };
}

function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return tr("только что");
  if (minutes < 60) return tr("{{minutes}} мин назад", { minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return tr("{{hours}} ч назад", { hours });
  return new Date(iso).toLocaleDateString("ru-RU", { timeZone: "Asia/Almaty" });
}

/**
 * Inbox for both roles (ТЗ 4.11, 5.11): changes of visits from MyDoc's change feed and waitlist
 * offers, «готовы результаты приёма». Texts are neutral and come from the gateway in Russian
 * (`INBOX_TEXTS` in @mydoc/shared) — tr() shows them in the interface language. Details open in
 * the visit itself. Opening marks everything read.
 */
export function InboxView({ topInset = true }: { topInset?: boolean }) {
  const router = useRouter();
  const role = useSession((s) => s.me?.activeRole);
  const query = useInbox();
  const upcoming = useAppointments("upcoming", { enabled: role === "patient" });
  const now = Date.now();
  const reminder =
    role === "patient"
      ? upcoming.data?.appointments.find((visit) => {
          const starts = myDocDayTimeToDate(visit.day, visit.timeFrom).getTime();
          return (
            starts > now &&
            starts - now <= 48 * 60 * 60_000 &&
            ["waiting", "confirmed", "prepaid"].includes(visit.status)
          );
        })
      : undefined;
  const { mutate: markRead } = useMarkInboxRead();
  const unread = query.data?.unread ?? 0;
  // Opening the inbox marks it read (after a moment, so the red dots are still seen).
  useEffect(() => {
    if (unread === 0) return undefined;
    const timer = setTimeout(() => markRead("all"), 1500);
    return () => clearTimeout(timer);
  }, [unread, markRead]);

  return (
    <Screen
      topInset={topInset}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      <AppText variant="title2" accessibilityRole="header">
        {tr("Входящие")}
      </AppText>
      {awaitingData(query) ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {reminder ? (
        <Card>
          <AppText variant="title3">{tr("Напоминание о приёме")}</AppText>
          <AppText variant="body">
            {formatDay(reminder.day, { withWeekday: true })}, {reminder.timeFrom}
          </AppText>
          <AppText variant="caption" tone="muted">
            {reminder.place.clinicName} · {reminder.place.branchName} · {reminder.doctor.name}
          </AppText>
          <Button
            title={tr("Открыть запись")}
            onPress={() =>
              router.push({
                pathname: "/appointment/[clinicId]/[id]",
                params: {
                  clinicId: reminder.place.clinicId,
                  id: String(reminder.id),
                  scope: "upcoming",
                },
              })
            }
          />
        </Card>
      ) : null}
      {query.isSuccess && query.data.items.length === 0 && !reminder ? (
        <EmptyState
          title={tr("Пока ничего нового")}
          body={tr(
            "Здесь появятся новые записи, переносы и отмены из МИС клиники и предложения листа ожидания.",
          )}
        />
      ) : null}
      <View style={styles.list}>
        {query.data?.items.map((item) => (
          <Item key={item.id} item={item} />
        ))}
      </View>
      <AppText variant="caption" tone="muted">
        {tr(
          "Уведомления клиники в WhatsApp приходят как раньше — push по тем же событиям выключены по умолчанию.",
        )}
      </AppText>
      <Button
        title={tr("Настроить push-уведомления")}
        variant="quiet"
        onPress={() =>
          router.push(role === "doctor" ? "/d/notification-settings" : "/notification-settings")
        }
      />
    </Screen>
  );
}

function Item({ item }: { item: MobileInboxItemDto }) {
  const router = useRouter();
  const role = useSession((s) => s.me?.activeRole);
  const { accentOf } = useActiveClinic("records");
  const accept = useAcceptOffer();
  const sent = useRef(false);
  const [, updateClock] = useState(0);
  const expiresAt = item.offerState?.expiresAt;
  const expired = Boolean(expiresAt && Date.parse(expiresAt) <= Date.now());
  const inactive = (expired && !item.offerState?.retryable) || item.offerState?.outcome === "taken";
  useEffect(() => {
    if (!expiresAt) return;
    const wait = Date.parse(expiresAt) - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => updateClock((revision) => revision + 1), wait + 5);
    return () => clearTimeout(timer);
  }, [expiresAt]);
  const when = item.day
    ? `${formatDay(item.day, { withWeekday: true })}${item.time ? `, ${item.time}` : ""}`
    : null;

  const previous = item.offerState?.previousStart;
  const daysEarlier =
    previous && item.day
      ? (Date.parse(previous.slice(0, 10) + "T00:00:00+05:00") -
          Date.parse(item.day + "T00:00:00+05:00")) /
        86400000
      : 0;
  const open = () => {
    if (!item.appointmentId) return;
    if (role === "doctor") {
      router.push({
        pathname: "/d/visit/[clinicId]/[id]",
        params: { clinicId: item.clinicId, id: String(item.appointmentId) },
      });
    } else if (item.kind === "visit.results") {
      router.push(visitResultsHref(item));
    } else if (item.kind !== "appointment.cancelled") {
      router.push({
        pathname: "/appointment/[clinicId]/[id]",
        params: { clinicId: item.clinicId, id: String(item.appointmentId), scope: "upcoming" },
      });
    }
  };
  const tappable =
    Boolean(item.appointmentId) &&
    item.kind !== null &&
    item.kind !== "waitlist.offer" &&
    !(role === "patient" && item.kind === "appointment.cancelled");

  return (
    <Card
      accent={accentOf(item.clinicId)}
      {...(tappable ? { onPress: open } : {})}
      accessibilityLabel={`${tr(item.title)}. ${when ?? ""}. ${item.clinicName}`}
    >
      <View style={styles.head}>
        <Ionicons
          name={item.kind === null ? "notifications-outline" : ICON[item.kind]}
          size={20}
          color={colors.primary}
        />
        <AppText variant="bodyStrong" style={styles.flex}>
          {tr(item.title)}
        </AppText>
        {!item.read ? <View style={styles.dot} accessibilityLabel={tr("Новое")} /> : null}
      </View>
      {when ? <AppText variant="title3">{when}</AppText> : null}
      <AppText variant="body" tone="muted">
        {tr(item.body)}
      </AppText>
      <AppText variant="caption" tone="muted">
        {item.clinicName} · {ago(item.createdAt)}
      </AppText>

      {item.kind === "waitlist.offer" && item.offerId ? (
        accept.isSuccess || item.offerState?.outcome === "booked" ? (
          <Notice
            tone="success"
            icon="checkmark-circle-outline"
            title={item.appointmentId ? tr("Запись перенесена") : tr("Вы записаны")}
            body={
              previous && when
                ? previous +
                  " → " +
                  when +
                  (daysEarlier > 0
                    ? " · " + tr("Дней раньше: {{days}}", { days: daysEarlier })
                    : "")
                : accept.data
                  ? `${formatDay(accept.data.appointment.day, { withWeekday: true })}, ${accept.data.appointment.timeFrom} · ${accept.data.appointment.doctor.name}`
                  : tr("Запись доступна в разделе «Мои записи».")
            }
          />
        ) : (
          <>
            {accept.error ? <ErrorState error={accept.error} /> : null}
            {expiresAt ? (
              <AppText variant="caption" tone="muted">
                {tr("Предложение действует до {{dateTime}}", {
                  dateTime: formatMyDocDateTime(new Date(expiresAt)).slice(0, 16),
                })}
              </AppText>
            ) : null}
            {inactive ? (
              <AppText variant="body">
                {item.offerState?.outcome === "taken"
                  ? tr("Время уже занято. Подписка остаётся активной.")
                  : tr("Срок предложения истёк. Мы продолжим искать для вас время.")}
              </AppText>
            ) : (
              <>
                <AppText variant="caption" tone="muted">
                  {tr("Доступность окна проверим при подтверждении.")}
                </AppText>
                <Button
                  title={
                    expired
                      ? tr("Проверить статус записи")
                      : item.appointmentId
                        ? tr("Перенести мою запись на это время")
                        : tr("Записаться на это время")
                  }
                  loading={accept.isPending}
                  disabled={isApiError(accept.error) && !accept.error.retryable}
                  onPress={() => {
                    if (sent.current || !item.offerId) return;
                    sent.current = true;
                    accept.mutate(item.offerId, {
                      onSettled: () => {
                        sent.current = false;
                      },
                    });
                  }}
                />
              </>
            )}
          </>
        )
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm },
  flex: { flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
});
