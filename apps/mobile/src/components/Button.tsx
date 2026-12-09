import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps } from "react-native";
import { colors, radius, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";

type Variant = "primary" | "secondary" | "quiet" | "danger";

export interface ButtonProps extends Omit<PressableProps, "children" | "style"> {
  title: string;
  variant?: Variant;
  loading?: boolean;
  /** Smaller text under the title, e.g. what the action leads to. */
  hint?: string;
}

const palette: Record<
  Variant,
  { bg: string; pressed: string; text: "onPrimary" | "primary" | "danger"; border?: string }
> = {
  primary: { bg: colors.primary, pressed: colors.primaryPressed, text: "onPrimary" },
  secondary: {
    bg: colors.surface,
    pressed: colors.primarySoft,
    text: "primary",
    border: colors.line,
  },
  quiet: { bg: "transparent", pressed: colors.primarySoft, text: "primary" },
  danger: { bg: colors.surface, pressed: colors.dangerSoft, text: "danger", border: colors.line },
};

export function Button({
  title,
  variant = "primary",
  loading = false,
  disabled,
  hint,
  ...props
}: ButtonProps) {
  const p = palette[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(inactive), busy: loading }}
      accessibilityLabel={title}
      disabled={inactive}
      {...props}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: pressed ? p.pressed : p.bg, opacity: inactive && !loading ? 0.5 : 1 },
        p.border ? { borderWidth: 1, borderColor: p.border } : null,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === "primary" ? colors.onPrimary : colors.primary} />
      ) : (
        <View style={styles.labels}>
          <AppText variant="bodyStrong" tone={p.text}>
            {title}
          </AppText>
          {hint ? (
            <AppText variant="caption" tone={variant === "primary" ? "onPrimary" : "muted"}>
              {hint}
            </AppText>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: touch + 4,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  labels: { alignItems: "center" },
});
