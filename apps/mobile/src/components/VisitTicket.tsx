import type { ComponentProps, ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { AppText } from "./AppText";
import { colors, fonts, radius, shadow } from "@/theme/tokens";

/** The ticket shares the app palette, so home and the other screens read as one product. */
export const ticketColors = {
  ink: colors.ink,
  muted: colors.inkMuted,
  paper: colors.paper,
  surface: colors.surface,
  edge: colors.line,
  accent: colors.primary,
  lime: colors.lime,
} as const;

export function TicketButton({
  label,
  onPress,
  secondary,
  quiet,
  icon,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  quiet?: boolean;
  icon?: ComponentProps<typeof Ionicons>["name"];
}) {
  const tint = secondary || quiet ? colors.primary : colors.onPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondary,
        quiet && styles.quiet,
        pressed && styles.pressed,
      ]}
    >
      {icon ? <Ionicons name={icon} size={quiet ? 18 : 20} color={tint} /> : null}
      <AppText variant={quiet ? "label" : "bodyStrong"} style={[styles.label, { color: tint }]}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function VisitTicket({
  main,
  stub,
  background = ticketColors.paper,
}: {
  main: ReactNode;
  stub: ReactNode;
  background?: string;
}) {
  return (
    <View style={styles.ticket}>
      <View style={styles.main}>{main}</View>
      <View style={styles.tear} accessible={false}>
        <View style={styles.perforation} />
        <View style={[styles.notch, styles.left, { backgroundColor: background }]} />
        <View style={[styles.notch, styles.right, { backgroundColor: background }]} />
      </View>
      <View style={styles.stub}>{stub}</View>
    </View>
  );
}

export const ticketType = StyleSheet.create({
  title: { color: ticketColors.ink, letterSpacing: -1.1 },
  ink: { color: ticketColors.ink },
  muted: { color: ticketColors.muted },
  number: {
    color: ticketColors.ink,
    fontFamily: fonts.bold,
    fontVariant: ["tabular-nums"],
    fontSize: 64,
    lineHeight: 70,
    letterSpacing: -3,
  },
});

const styles = StyleSheet.create({
  ticket: {
    backgroundColor: ticketColors.surface,
    borderColor: ticketColors.edge,
    borderWidth: 1,
    borderRadius: radius.lg,
    ...shadow.card,
  },
  main: { padding: 20, paddingBottom: 15, gap: 9 },
  stub: { padding: 20, paddingTop: 14, gap: 6 },
  tear: { height: 22, justifyContent: "center" },
  perforation: {
    marginHorizontal: 14,
    borderTopWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.lineStrong,
  },
  notch: {
    position: "absolute",
    top: 1,
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  left: { left: -11 },
  right: { right: -11 },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minWidth: 44,
    minHeight: 54,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  secondary: {
    minHeight: 46,
    backgroundColor: colors.surface,
    borderColor: colors.line,
  },
  quiet: {
    minHeight: 44,
    backgroundColor: colors.primarySoft,
    borderColor: "transparent",
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 6,
    borderRadius: radius.pill,
  },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
  label: { textAlign: "center" },
});
