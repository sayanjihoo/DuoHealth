import { Pressable, ScrollView, StyleSheet } from "react-native";
import { addDaysToMyDocDate, todayInMyDoc } from "@mydoc/shared";
import { colors, radius, space, type as typeScale } from "@/theme/tokens";
import { AppText } from "./AppText";

const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

/** Weekday and month from a MyDoc date, computed in UTC so the device time zone never shifts it. */
export function describeDay(day: string): { weekday: string; date: number; month: string } {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
  return { weekday, date: d, month: MONTHS[m - 1]! };
}

/** Horizontal strip of days starting today (MyDoc time, UTC+5). */
export function DayStrip({
  value,
  onChange,
  days = 14,
  accent = colors.primary,
}: {
  value: string;
  onChange: (day: string) => void;
  days?: number;
  accent?: string;
}) {
  const today = todayInMyDoc();
  const list = Array.from({ length: days }, (_, i) => addDaysToMyDocDate(today, i));
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {list.map((day) => {
        const selected = day === value;
        const { weekday, date, month } = describeDay(day);
        return (
          <Pressable
            key={day}
            onPress={() => onChange(day)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${weekday}, ${date} ${month}`}
            style={[styles.day, selected && { backgroundColor: accent, borderColor: accent }]}
          >
            <AppText variant="caption" tone={selected ? "onPrimary" : "muted"}>
              {day === today ? "Сегодня" : weekday}
            </AppText>
            <AppText
              variant="title3"
              tone={selected ? "onPrimary" : "ink"}
              style={typeScale.title3}
            >
              {date}
            </AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: space.sm, paddingVertical: space.xs },
  day: {
    minWidth: 60,
    minHeight: 60,
    paddingHorizontal: space.sm,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
});
