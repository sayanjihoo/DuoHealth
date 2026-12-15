import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  formatMyDocDateTime,
  myDocDayTimeToDate,
  todayInMyDoc,
  type Appointment,
} from "@mydoc/shared";
import { useRouter } from "expo-router";
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  Platform,
  type ScrollView,
  StyleSheet,
  Vibration,
  View,
  type ViewStyle,
} from "react-native";
import { useTranslation } from "react-i18next";
import { useInbox } from "@/api/inbox";
import { useAppointments, useVisits } from "@/api/patient";
import { appointmentGuides } from "@/components/AppointmentPreparation";
import { AppText } from "@/components/AppText";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { Field } from "@/components/Field";
import { visitResultsHref } from "@/components/InboxView";
import { Notice } from "@/components/Pieces";
import { QuickTile, QuickTiles } from "@/components/QuickTile";
import { Screen } from "@/components/Screen";
import { ErrorState, LoadingState } from "@/components/States";
import { TicketButton, VisitTicket, ticketColors, ticketType } from "@/components/VisitTicket";
import { tr } from "@/i18n/tr";
import { formatDayLong, STATUS_LABEL } from "@/lib/format";
import { awaitingData } from "@/lib/queryState";
import { useActiveClinic } from "@/state/useActiveClinic";
import { useSession } from "@/state/session";

type DemoStep = "waiting" | "called" | "doctor";
type TicketSettings = { minutes?: number; questions?: string };

const clinicTime = (value: string) => formatMyDocDateTime(new Date(value)).slice(0, 16);

export default function PatientHome() {
  const { t } = useTranslation();
  const router = useRouter();
  const patient = useSession((state) => state.me?.userId);
  const { query, clinic, branch } = useActiveClinic("records");
  const upcoming = useAppointments("upcoming");
  const inbox = useInbox();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [now, setNow] = useState(() => Date.now());
  const [tickets, setTickets] = useState<Record<string, TicketSettings>>({});
  const [demo, setDemo] = useState<{ key: string; step: DemoStep }>();
  useEffect(() => {
    const wake = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(wake);
  }, []);

  const next = upcoming.data?.appointments.find(
    (appointment) =>
      appointment.place.clinicId === clinic?.id &&
      (!branch || appointment.place.branchId === branch.id) &&
      appointment.status !== "cancelled" &&
      appointment.status !== "noShow" &&
      appointment.status !== "came" &&
      myDocDayTimeToDate(appointment.day, appointment.timeTo).getTime() > now,
  );
  const key = next ? `${patient}:${next.place.clinicId}:${next.id}` : null;
  const values = (key && tickets[key]) || {};
  const demoStep = demo?.key === key && next?.place.source === "mock" ? demo.step : undefined;
  const background = demoStep === "called" ? ticketColors.lime : ticketColors.paper;
  const visitClinicId = !next && upcoming.isSuccess ? (clinic?.id ?? null) : null;
  const visits = useVisits(visitClinicId);
  const last = visits.data?.visits.find((visit) => !branch || visit.place.branchId === branch.id);
  const results = inbox.data?.items.find(
    (item) =>
      item.kind === "visit.results" &&
      !item.read &&
      item.clinicId === clinic?.id &&
      item.appointmentId !== null,
  );
  const offer = inbox.data?.items.find(
    (item) =>
      item.kind === "waitlist.offer" &&
      item.clinicId === clinic?.id &&
      item.offerState?.outcome === "sent" &&
      item.offerState.expiresAt &&
      Date.parse(item.offerState.expiresAt) > now,
  );
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, { dx, dy }) =>
          dx < -22 && Math.abs(dx) > Math.abs(dy) * 1.7,
        onPanResponderRelease: (_, { dx }) => {
          if (dx < -56) router.navigate("/records");
        },
      }),
    [router],
  );
  const openVisit = (visit: Appointment) =>
    router.push({
      pathname: "/appointment/[clinicId]/[id]",
      params: { clinicId: visit.place.clinicId, id: String(visit.id), scope: "upcoming" },
    });
  const changeDemo = (step: DemoStep) => {
    if (!key || next?.place.source !== "mock") return;
    if (step === "called" && Platform.OS !== "web") Vibration.vibrate(180);
    setDemo({ key, step });
  };
  const status = results ? tr("Заключение опубликовано") : tr("После приёма");
  const unread = inbox.data?.items.filter((item) => !item.read).length ?? 0;

  return (
    <Screen
      backgroundColor={background}
      scrollRef={scroll}
      header={<ClinicRibbon compact />}
      refreshing={
        query.isRefetching || upcoming.isRefetching || visits.isRefetching || inbox.isRefetching
      }
      onRefresh={() => {
        void query.refetch();
        void upcoming.refetch();
        if (visitClinicId) void visits.refetch();
        void inbox.refetch();
      }}
      footer={
        demoStep ? null : (
          <View style={styles.footer}>
            <TicketButton
              icon="add-circle-outline"
              label={tr("Новый талон")}
              onPress={() => router.push("/book")}
            />
          </View>
        )
      }
    >
      <View style={styles.head}>
        <AppText variant="title2" style={ticketType.title}>
          {tr("Живой талон")}
        </AppText>
        {!demoStep ? (
          <TicketButton
            icon="ellipsis-horizontal"
            label={tr("Ещё")}
            quiet
            onPress={() => router.navigate("/more")}
          />
        ) : null}
      </View>
      {awaitingData(upcoming) || awaitingData(query) || (!results && awaitingData(visits)) ? (
        <LoadingState />
      ) : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {upcoming.error ? (
        <ErrorState error={upcoming.error} onRetry={() => void upcoming.refetch()} />
      ) : null}
      {upcoming.data?.unavailableClinics.some((item) => item.clinicId === clinic?.id) ? (
        <Notice
          tone="warning"
          icon="cloud-offline-outline"
          title={tr("Список может быть неполным")}
          onPress={() => void upcoming.refetch()}
        />
      ) : null}
      {offer?.offerState?.expiresAt ? (
        <Notice
          tone="success"
          icon="flash-outline"
          title={tr("Предложение получено")}
          body={tr("Предложение действует до {{dateTime}}", {
            dateTime: clinicTime(offer.offerState.expiresAt),
          })}
          onPress={() => router.push("/notifications")}
        />
      ) : null}
      <View {...swipe.panHandlers} style={swipeStyle}>
        {next ? (
          <ActiveTicket
            key={key ?? undefined}
            appointment={next}
            background={background}
            now={now}
            values={values}
            onChange={(value) => {
              if (key) setTickets((current) => ({ ...current, [key]: value }));
              if (values.minutes !== value.minutes) scroll.current?.scrollTo({ y: 0 });
            }}
            open={() => openVisit(next)}
            demoStep={demoStep}
            changeDemo={changeDemo}
            closeDemo={() => setDemo(undefined)}
          />
        ) : results || last ? (
          <VisitTicket
            main={
              <>
                <AppText variant="label" style={ticketType.muted}>
                  {status}
                </AppText>
                <AppText variant="title2" style={ticketType.title}>
                  {last && !results ? last.doctor.name : tr("Результат приёма")}
                </AppText>
                {last && !results ? (
                  <AppText style={ticketType.muted}>
                    {formatDayLong(last.day)} · {last.time}
                  </AppText>
                ) : null}
              </>
            }
            stub={
              <TicketButton
                label={tr("Открыть заключение")}
                onPress={() => {
                  if (results) router.push(visitResultsHref(results));
                  else if (last)
                    router.push({
                      pathname: "/visit/[clinicId]/[id]",
                      params: { clinicId: last.place.clinicId, id: String(last.id) },
                    });
                }}
              />
            }
          />
        ) : upcoming.isSuccess && query.isSuccess && !awaitingData(visits) ? (
          <VisitTicket
            main={
              <AppText variant="title2" style={ticketType.title}>
                {tr("Ближайших приёмов нет")}
              </AppText>
            }
            stub={
              <TicketButton
                label={tr("Подобрать время")}
                secondary
                onPress={() => router.push("/booking-assistant")}
              />
            }
          />
        ) : null}
      </View>
      {next && results ? (
        <TicketButton
          label={tr("Готовы результаты приёма")}
          secondary
          onPress={() => router.push(visitResultsHref(results))}
        />
      ) : null}
      {!demoStep ? (
        <QuickTiles>
          <QuickTile
            icon="document-text-outline"
            label={t("patient.tabs.records")}
            onPress={() => router.navigate("/records")}
          />
          <QuickTile
            icon="calendar-outline"
            label={tr("Мои записи")}
            onPress={() => router.navigate("/appointments")}
          />
          <QuickTile
            icon="notifications-outline"
            label={tr("Уведомления")}
            badge={unread}
            onPress={() => router.push("/notifications")}
          />
          <QuickTile
            icon="sparkles-outline"
            label={tr("Подобрать время")}
            onPress={() => router.push("/booking-assistant")}
          />
        </QuickTiles>
      ) : null}
    </Screen>
  );
}

function ActiveTicket({
  appointment,
  background,
  now,
  values,
  onChange,
  open,
  demoStep,
  changeDemo,
  closeDemo,
}: {
  appointment: Appointment;
  background: string;
  now: number;
  values: TicketSettings;
  onChange: (values: TicketSettings) => void;
  open: () => void;
  demoStep?: DemoStep;
  changeDemo: (step: DemoStep) => void;
  closeDemo: () => void;
}) {
  const who = appointment.doctor.name;
  const sameDay = appointment.day === todayInMyDoc(new Date(now));
  const starts = myDocDayTimeToDate(appointment.day, appointment.timeFrom).getTime();
  const leaveAt =
    sameDay && values.minutes && now < starts ? starts - values.minutes * 60_000 : null;
  const [showTrip, setShowTrip] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const reveal = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (demoStep !== "called") return;
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduceMotion) => {
        if (!active || reduceMotion) return;
        reveal.setValue(0);
        Animated.timing(reveal, {
          toValue: 1,
          duration: 210,
          useNativeDriver: Platform.OS !== "web",
        }).start();
      })
      .catch(() => {});
    return () => {
      active = false;
      reveal.stopAnimation();
      reveal.setValue(1);
    };
  }, [demoStep, reveal]);
  const guides = appointmentGuides(appointment, false, now);
  const location = [appointment.place.branchName, appointment.place.branchAddress]
    .filter(Boolean)
    .join(" · ");
  const size = (value: string) => (
    <AppText variant="time" style={ticketType.number} maxFontSizeMultiplier={1.15}>
      {value}
    </AppText>
  );
  const noteField = (
    <Field
      multiline
      style={styles.note}
      maxLength={300}
      label={tr("Мои вопросы врачу")}
      value={values.questions ?? ""}
      onChangeText={(questions) => onChange({ ...values, questions })}
    />
  );

  if (demoStep) {
    const label = demoStep === "called" ? tr("Вас приглашают") : tr("Ваш талон");
    return (
      <VisitTicket
        background={background}
        main={
          <>
            <AppText variant="caption" style={ticketType.muted}>
              {tr("Демо очереди")}
            </AppText>
            {demoStep === "doctor" ? (
              <>
                <AppText variant="label" style={ticketType.muted}>
                  {tr("У врача")}
                </AppText>
                <AppText variant="title2" style={ticketType.title}>
                  {who}
                </AppText>
              </>
            ) : (
              <View accessibilityLiveRegion="polite">
                <AppText variant="label" style={ticketType.ink}>
                  {label}
                </AppText>
                <Animated.View
                  style={{
                    opacity: reveal,
                    transform: [
                      {
                        translateY: reveal.interpolate({
                          inputRange: [0, 1],
                          outputRange: [12, 0],
                        }),
                      },
                    ],
                  }}
                >
                  {size("A17")}
                </Animated.View>
                <AppText style={ticketType.ink}>
                  {demoStep === "waiting" ? tr("Сейчас принимают A16") : tr("Этаж 2 · кабинет 214")}
                </AppText>
              </View>
            )}
          </>
        }
        stub={
          <>
            {demoStep === "doctor" ? (
              noteField
            ) : (
              <TicketButton
                label={demoStep === "waiting" ? tr("Следующий пациент") : tr("К врачу")}
                onPress={() => changeDemo(demoStep === "waiting" ? "called" : "doctor")}
              />
            )}
            <TicketButton label={tr("Выйти из демо")} quiet onPress={closeDemo} />
          </>
        }
      />
    );
  }

  return (
    <VisitTicket
      main={
        <>
          <View style={styles.dateRow}>
            <AppText variant="label" style={ticketType.muted}>
              {formatDayLong(appointment.day)}
            </AppText>
            <AppText variant="caption" style={ticketType.muted}>
              {appointment.attendance?.confirmed
                ? tr("Вы подтвердили визит")
                : tr(STATUS_LABEL[appointment.status])}
            </AppText>
          </View>
          {leaveAt !== null ? (
            <>
              <AppText variant="label" style={ticketType.ink}>
                {leaveAt <= now ? tr("Пора выходить · приём в") : tr("Выйти из дома")}
              </AppText>
              {size(
                leaveAt <= now
                  ? appointment.timeFrom
                  : formatMyDocDateTime(new Date(leaveAt)).slice(11, 16),
              )}
              <AppText style={ticketType.muted}>
                {tr("Приём в {{time}} · дорога {{minutes}} мин", {
                  time: appointment.timeFrom,
                  minutes: values.minutes,
                })}
              </AppText>
            </>
          ) : (
            size(appointment.timeFrom)
          )}
          <AppText variant="title3" style={ticketType.title}>
            {who}
          </AppText>
          <AppText style={ticketType.muted}>
            {appointment.serviceNamesDeferred
              ? tr("Услуги в деталях приёма")
              : appointment.services.map((service) => service.name).join(" · ")}
          </AppText>
        </>
      }
      stub={
        <>
          <AppText variant="bodyStrong" style={ticketType.ink}>
            {location}
          </AppText>
          <TicketButton label={tr("Открыть запись")} secondary onPress={open} />
          <View style={styles.links}>
            {guides.length ? (
              <TicketButton
                label={tr("Как подготовиться")}
                quiet
                onPress={() => setShowGuide(!showGuide)}
              />
            ) : null}
            {now < starts ? (
              <TicketButton
                quiet
                label={tr("Время на дорогу")}
                onPress={() => setShowTrip(!showTrip)}
              />
            ) : null}
            <TicketButton
              quiet
              label={tr("Мои вопросы врачу")}
              onPress={() => setShowNotes(!showNotes)}
            />
            {appointment.place.source === "mock" ? (
              <TicketButton
                quiet
                label={tr("Демо очереди")}
                onPress={() => changeDemo("waiting")}
              />
            ) : null}
          </View>
          {showGuide && guides.length ? (
            <View style={styles.guide}>
              <AppText variant="caption" style={ticketType.muted}>
                {tr("Памятка демо-клиники")}
              </AppText>
              {guides.map(({ id, material }) => (
                <AppText key={id}>{tr(material)}</AppText>
              ))}
            </View>
          ) : null}
          {showTrip && now < starts ? (
            <View style={styles.links}>
              {[15, 30, 45, 60].map((minutes) => (
                <TicketButton
                  key={minutes}
                  secondary={values.minutes !== minutes}
                  label={tr("{{minutes}} мин", { minutes })}
                  onPress={() => {
                    onChange({ ...values, minutes });
                    setShowTrip(false);
                  }}
                />
              ))}
            </View>
          ) : null}
          {showNotes ? noteField : null}
        </>
      }
    />
  );
}

/** Web only: vertical scrolling stays with the browser, the sideways swipe goes to the ticket. */
const swipeStyle = { touchAction: "pan-y" } as unknown as ViewStyle;

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 6,
  },
  dateRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 6 },
  links: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  note: { minHeight: 116, textAlignVertical: "top" },
  guide: { borderLeftWidth: 2, borderColor: ticketColors.lime, paddingLeft: 10 },
  footer: { paddingHorizontal: 16, paddingVertical: 8 },
});
