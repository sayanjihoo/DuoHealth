import { useEffect } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { StartTimeItem } from "@mydoc/shared";
import { useAvailability } from "@/api/patient";
import { describeDay } from "./DayStrip";
import { AppText } from "./AppText";
import { Chip } from "./Pieces";
import { EmptyState, ErrorState, LoadingState } from "./States";
import { colors, space } from "@/theme/tokens";
import { N_, tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

const PARTS: { key: StartTimeItem["part"]; label: string }[] = [
  { key: "morning", label: N_("Утро") },
  { key: "day", label: N_("День") },
  { key: "evening", label: N_("Вечер") },
];

/**
 * Days that really have free time (MyDoc available_dates) and start times grouped into
 * morning / day / evening. Used by the booking wizard and by rescheduling.
 */
export function SlotPicker({
  clinicId,
  branchId,
  serviceIds,
  doctorId,
  day,
  time,
  onDay,
  onTime,
  accent = colors.primary,
}: {
  clinicId: string;
  branchId: number;
  serviceIds: number[];
  doctorId: number;
  day: string | null;
  time: string | null;
  onDay: (day: string) => void;
  onTime: (time: string) => void;
  accent?: string | undefined;
}) {
  const query = useAvailability({ clinicId, branchId, serviceIds, doctorId, date: day });
  const data = query.data;

  // First open: MyDoc picks the first free day — remember it as the selected one.
  useEffect(() => {
    if (!day && data?.date) onDay(data.date);
  }, [day, data?.date, onDay]);

  if (awaitingData(query)) return <LoadingState label={tr("Ищем свободное время…")} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!data) return null;

  if (data.availableDates.length === 0) {
    return (
      <EmptyState
        title={tr("Свободного времени нет")}
        body={tr(
          "У врача нет окон на ближайшие недели. Выберите другого врача или позвоните в клинику.",
        )}
      />
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.days}
      >
        {data.availableDates.map((d) => {
          const { weekday, date, month } = describeDay(d);
          return (
            <Chip
              key={d}
              label={`${date} ${month}`}
              sublabel={weekday}
              selected={d === (day ?? data.date)}
              onPress={() => onDay(d)}
              accent={accent}
            />
          );
        })}
      </ScrollView>

      {query.isFetching && !awaitingData(query) ? (
        <AppText variant="caption" tone="muted">
          {tr("Обновляем время…")}
        </AppText>
      ) : null}

      {data.times.length === 0 ? (
        <EmptyState title={tr("На этот день времени уже нет")} body={tr("Выберите другой день.")} />
      ) : (
        PARTS.map((part) => {
          const times = data.times.filter((t) => t.part === part.key);
          if (!times.length) return null;
          return (
            <View key={part.key} style={styles.part}>
              <AppText variant="label" tone="muted">
                {tr(part.label)}
              </AppText>
              <View style={styles.grid}>
                {times.map((t) => (
                  <Chip
                    key={t.time}
                    label={t.time}
                    selected={t.time === time}
                    onPress={() => onTime(t.time)}
                    accent={accent}
                  />
                ))}
              </View>
            </View>
          );
        })
      )}
      <AppText variant="caption" tone="muted">
        {tr("Длительность приёма — около {{durationMin}} мин. Время местное (UTC+5).", {
          durationMin: data.durationMin,
        })}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space.md },
  days: { gap: space.sm, paddingVertical: space.xs },
  part: { gap: space.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
