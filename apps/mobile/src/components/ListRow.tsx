import { Pressable, StyleSheet, View } from "react-native";
import { colors, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";

export function ListRow({
  title,
  detail,
  onPress,
  tone = "ink",
  disabled,
}: {
  title: string;
  detail?: string;
  onPress?: () => void;
  tone?: "ink" | "danger" | "primary";
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.primarySoft }]}
    >
      <View style={styles.text}>
        <AppText variant="body" tone={disabled ? "faint" : tone}>
          {title}
        </AppText>
        {detail ? (
          <AppText variant="caption" tone="muted">
            {detail}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}

export function ListGroup({ children }: { children: React.ReactNode }) {
  return <View style={styles.group}>{children}</View>;
}

const styles = StyleSheet.create({
  group: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: "hidden",
  },
  row: {
    minHeight: touch + 8,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    justifyContent: "center",
  },
  text: { gap: space.xxs },
});
