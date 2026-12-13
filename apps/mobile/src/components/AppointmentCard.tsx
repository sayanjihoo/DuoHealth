import { StyleSheet, View } from "react-native";
import type { Appointment } from "@mydoc/shared";
import { formatDay, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import { AppText } from "./AppText";
import { Card, StatusChip } from "./Pieces";
import { space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";

/**
 * One visit in a list. The stripe is the clinic's ribbon colour: the person sees at a glance
 * which clinic every visit belongs to, even in the mixed list of all clinics (ТЗ 3.1).
 */
export function AppointmentCard({
  appointment: a,
  accent,
  onPress,
}: {
  appointment: Appointment;
  accent: string | undefined;
  onPress?: () => void;
}) {
  const service = a.serviceNamesDeferred
    ? tr("Услуги в деталях приёма")
    : a.services.map((s) => s.name).join(", ");
  const when = `${formatDay(a.day, { withWeekday: true })}, ${a.timeFrom}`;
  return (
    <Card
      accent={accent}
      {...(onPress ? { onPress } : {})}
      accessibilityLabel={`${when}. ${a.doctor.name}. ${service}. ${a.place.clinicName}. ${tr(STATUS_LABEL[a.status])}`}
    >
      <View style={styles.top}>
        <AppText variant="title3" style={a.status === "cancelled" ? styles.struck : undefined}>
          {when}
        </AppText>
        <StatusChip label={tr(STATUS_LABEL[a.status])} tone={STATUS_TONE[a.status]} />
      </View>
      <View style={styles.lines}>
        <AppText variant="bodyStrong">{a.doctor.name}</AppText>
        <AppText variant="body" tone="muted">
          {[a.doctor.position, service].filter(Boolean).join(" · ")}
        </AppText>
        <AppText variant="caption" tone="muted">
          {a.place.clinicName} · {a.place.branchName}
        </AppText>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: space.sm,
    flexWrap: "wrap",
  },
  lines: { gap: space.xxs },
  struck: { textDecorationLine: "line-through" },
});
