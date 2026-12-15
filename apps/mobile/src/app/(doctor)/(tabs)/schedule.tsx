import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { todayInMyDoc, type ScheduleItem } from "@mydoc/shared";
import { useSchedule } from "@/api/doctor";
import { AppText } from "@/components/AppText";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { DayStrip } from "@/components/DayStrip";
import { DoctorDaySummary } from "@/components/DoctorDaySummary";
import { StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDayLong, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { colors, radius, space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/**
 * ТЗ 5.1–5.2: the doctor's day in the clinic and branch of the ribbon — time, duration, service,
 * patient, status. Refreshes every minute, so a visit booked in the app appears on its own.
 */
export default function Schedule() {
  const { t } = useTranslation();
  const router = useRouter();
  const [day, setDay] = useState(todayInMyDoc());
  const { query: clinicsQuery, clinics, clinic, branch, accent } = useActiveClinic("records");
  const schedule = useSchedule(clinic?.id ?? null, day, branch?.id ?? null);
  const items = schedule.data?.items ?? [];

  return (
    <Screen
      header={<ClinicRibbon />}
      refreshing={schedule.isRefetching}
      onRefresh={() => void schedule.refetch()}
    >
      <View style={styles.title}>
        <AppText variant="title2" accessibilityRole="header">
          {day === todayInMyDoc() ? `${t("doctor.today")}, ` : ""}
          {formatDayLong(day)}
        </AppText>
        {schedule.isSuccess ? (
          <AppText variant="caption" tone="muted">
            {items.length ? tr("Записей: {{length}}", { length: items.length }) : tr("Записей нет")}
            {schedule.data.doctor ? ` · ${schedule.data.doctor.name}` : ""}
          </AppText>
        ) : null}
      </View>

      <DayStrip value={day} onChange={setDay} {...(accent ? { accent } : {})} />
      {schedule.isSuccess && items.length ? <DoctorDaySummary day={day} items={items} /> : null}
      {clinicsQuery.error ? (
        <ErrorState error={clinicsQuery.error} onRetry={() => void clinicsQuery.refetch()} />
      ) : null}
      {clinicsQuery.isSuccess && clinics.length === 0 ? (
        <EmptyState title={t("doctor.noClinics")} />
      ) : null}

      {awaitingData(schedule) ? <LoadingState label={tr("Загружаем расписание из МИС…")} /> : null}
      {schedule.error ? (
        <ErrorState error={schedule.error} onRetry={() => void schedule.refetch()} />
      ) : null}
      {schedule.isSuccess && items.length === 0 ? (
        <EmptyState
          title={tr("На этот день записей нет")}
          body={tr(
            "Новые записи пациентов появятся здесь сами — расписание обновляется каждую минуту.",
          )}
        />
      ) : null}

      <View style={styles.list}>
        {items.map((item) => (
          <Row
            key={item.id}
            item={item}
            accent={accent}
            onPress={() =>
              router.push({
                pathname: "/d/visit/[clinicId]/[id]",
                params: { clinicId: item.place.clinicId, id: String(item.id) },
              })
            }
          />
        ))}
      </View>
    </Screen>
  );
}

function Row({
  item,
  accent,
  onPress,
}: {
  item: ScheduleItem;
  accent: string | undefined;
  onPress: () => void;
}) {
  const p = item.patient;
  const who = [
    p.age !== null ? tr("{{age}} лет", { age: p.age }) : null,
    p.sex === "female" ? tr("ж") : p.sex === "male" ? tr("м") : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.timeFrom}, ${p.name}, ${item.services.map((s) => s.name).join(", ")}, ${tr(STATUS_LABEL[item.status])}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.primarySoft }]}
    >
      <View style={[styles.timeCol, { borderRightColor: accent ?? colors.primary }]}>
        <AppText variant="title3">{item.timeFrom}</AppText>
        <AppText variant="caption" tone="muted">
          {item.timeTo}
        </AppText>
        <AppText variant="caption" tone="muted">
          {tr("{{durationMin}} мин", { durationMin: item.durationMin })}
        </AppText>
      </View>
      <View style={styles.body}>
        <AppText variant="bodyStrong">{p.name}</AppText>
        <AppText variant="caption" tone="muted">
          {[who, item.place.branchName].filter(Boolean).join(" · ")}
        </AppText>
        <AppText variant="body">{item.services.map((s) => s.name).join(", ")}</AppText>
        <View style={styles.chips}>
          <StatusChip label={tr(STATUS_LABEL[item.status])} tone={STATUS_TONE[item.status]} />
          {item.fromApp ? <StatusChip label={tr("Из приложения")} tone="neutral" /> : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { gap: space.xxs },
  list: { gap: space.sm },
  row: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: "hidden",
  },
  timeCol: {
    // grows with large text instead of pressing the time against the clinic stripe
    minWidth: 76,
    paddingHorizontal: space.sm,
    paddingVertical: space.md,
    alignItems: "center",
    borderRightWidth: 4,
    gap: space.xxs,
  },
  body: { flex: 1, padding: space.md, gap: space.xxs },
  chips: { flexDirection: "row", gap: space.sm, flexWrap: "wrap", marginTop: space.xs },
});
