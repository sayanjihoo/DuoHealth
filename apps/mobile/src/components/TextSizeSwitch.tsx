import { Pressable, StyleSheet, View } from "react-native";
import { N_, tr } from "@/i18n/tr";
import { useTextSize, type TextSize } from "@/state/textSize";
import { colors, radius, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Segmented } from "./Segmented";

const SIZES: { value: TextSize; label: string }[] = [
  { value: "normal", label: N_("Обычный") },
  { value: "large", label: N_("Крупный") },
  { value: "xlarge", label: N_("Очень крупный") },
];

/** «Обычный / Крупный / Очень крупный» — for profile; applies at once, remembered on the phone. */
export function TextSizeSwitch() {
  const size = useTextSize((s) => s.size);
  const setSize = useTextSize((s) => s.setSize);
  return (
    <View style={styles.wrap}>
      <AppText variant="label" tone="muted">
        {tr("Размер текста")}
      </AppText>
      <Segmented
        value={size}
        options={SIZES.map((o) => ({ value: o.value, label: tr(o.label) }))}
        onChange={setSize}
      />
    </View>
  );
}

/** Compact «Аа» button for the first screen: each press makes the text one step larger. */
export function TextSizeButton() {
  const size = useTextSize((s) => s.size);
  const setSize = useTextSize((s) => s.setSize);
  const index = SIZES.findIndex((o) => o.value === size);
  const next = SIZES[(index + 1) % SIZES.length]!;
  return (
    <Pressable
      onPress={() => setSize(next.value)}
      accessibilityRole="button"
      accessibilityLabel={tr("Размер текста: {{size}}", { size: tr(SIZES[index]!.label) })}
      accessibilityHint={tr("Нажмите, чтобы сделать: {{size}}", { size: tr(next.label) })}
      style={({ pressed }) => [styles.button, pressed && { backgroundColor: colors.primarySoft }]}
    >
      <AppText variant="title3" tone="primary" maxFontSizeMultiplier={1.3}>
        {tr("Аа")}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  button: {
    minWidth: touch + 8,
    minHeight: touch,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
});
