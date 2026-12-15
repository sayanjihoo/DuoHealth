import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { secondsSinceMyDocMidnight, todayInMyDoc, type ScheduleItem } from "@mydoc/shared";
import { AppText } from "./AppText";
import { tr } from "@/i18n/tr";
import { colors, radius, space } from "@/theme/tokens";

const toSec = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 3600 + (m ?? 0) * 60;
};

/**
 * The doctor's day at a glance, counted from the MIS schedule only: visits, who is next, how many
 * have come, are still waiting or were cancelled. A dark workspace header keeps the doctor's
 * screens apart from the patient's at a glance.
 */
export function DoctorDaySummary({ day, items }: { day: string; items: ScheduleItem[] }) {
  const active = items.filter((i) => i.status !== "cancelled");
  const came = items.filter((i) => i.status === "came").length;
  const noShow = items.filter((i) => i.status === "noShow").length;
  const cancelled = items.length - active.length;
  const waiting = active.length - came - noShow;
  const isToday = day === todayInMyDoc();
  const now = secondsSinceMyDocMidnight();
  const next = isToday
    ? active.find((i) => i.status !== "came" && i.status !== "noShow" && toSec(i.timeTo) > now)
    : null;

  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={styles.stats}>
        <Stat value={active.length} label={tr("приёмов")} />
        <Stat value={waiting} label={tr("ожидают")} accent />
        <Stat value={came} label={tr("состоялись")} />
        {cancelled ? <Stat value={cancelled} label={tr("отменены")} /> : null}
      </View>
      {next ? (
        <View style={styles.next}>
          <Ionicons name="time-outline" size={18} color={colors.lime} />
          <AppText variant="bodyStrong" tone="onMidnight" style={styles.flex}>
            {tr("Следующий: {{time}} · {{name}}", { time: next.timeFrom, name: next.patient.name })}
          </AppText>
        </View>
      ) : isToday && active.length ? (
        <AppText variant="caption" tone="onMidnightMuted">
          {tr("Приёмов на сегодня больше нет")}
        </AppText>
      ) : null}
    </View>
  );
}

function Stat({ value, label, accent }: { value: number; label: string; accent?: boolean }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${value} ${label}`}>
      <AppText variant="title2" tone={accent ? "lime" : "onMidnight"} style={styles.number}>
        {value}
      </AppText>
      <AppText variant="caption" tone="onMidnightMuted">
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.midnight,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
  },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: space.lg },
  stat: { minWidth: 64, gap: space.xxs },
  next: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.midnightRaised,
  },
  flex: { flex: 1 },
  number: { fontVariant: ["tabular-nums"] },
});
