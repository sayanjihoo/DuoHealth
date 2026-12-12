import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import { fonts } from "@/theme/tokens";

export const ticketColors = {
  ink: "#27182D",
  muted: "#695E69",
  paper: "#F4EFE8",
  surface: "#FFFFFF",
  edge: "#DFD7DC",
  lime: "#D9FA62",
} as const;

export function TicketButton({
  label,
  onPress,
  secondary,
  quiet,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  quiet?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondary,
        quiet && styles.quiet,
        pressed && styles.pressed,
      ]}
    >
      <AppText variant="bodyStrong" style={secondary || quiet ? styles.ink : styles.onInk}>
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
    overflow: "hidden",
  },
  main: { padding: 20, paddingBottom: 15, gap: 9 },
  stub: { padding: 20, paddingTop: 14, gap: 6 },
  tear: { height: 22, justifyContent: "center" },
  perforation: {
    marginHorizontal: 14,
    borderTopWidth: 1,
    borderStyle: "dashed",
    borderColor: "#AEA2AE",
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
    alignItems: "center",
    justifyContent: "center",
    minWidth: 44,
    minHeight: 54,
    paddingVertical: 10,
    paddingHorizontal: 18,
    backgroundColor: ticketColors.ink,
    borderWidth: 1,
    borderColor: ticketColors.ink,
  },
  secondary: {
    minHeight: 44,
    backgroundColor: "transparent",
    borderColor: ticketColors.edge,
  },
  quiet: {
    minHeight: 44,
    backgroundColor: "transparent",
    borderColor: "transparent",
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  pressed: { opacity: 0.76 },
  ink: { color: ticketColors.ink, textAlign: "center" },
  onInk: { color: ticketColors.surface, textAlign: "center" },
});
