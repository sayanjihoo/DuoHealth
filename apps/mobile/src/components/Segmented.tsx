import { Pressable, StyleSheet, View } from "react-native";
import { colors, radius, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.track} accessibilityRole="tablist">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={[styles.item, selected && styles.selected]}
          >
            <AppText variant="label" tone={selected ? "ink" : "muted"} style={styles.label}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    backgroundColor: colors.line,
    borderRadius: radius.md,
    padding: space.xxs + 1,
  },
  item: {
    flex: 1,
    minHeight: touch - 4,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.xs,
    paddingVertical: space.xs,
    borderRadius: radius.sm + 2,
  },
  // a long option wraps to two centred lines at large text instead of being cut
  label: { textAlign: "center" },
  selected: { backgroundColor: colors.surface },
});
