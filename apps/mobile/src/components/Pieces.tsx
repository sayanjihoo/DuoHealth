import type { ReactNode } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { StatusTone } from "@/lib/format";
import { colors, radius, shadow, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";

const TONES: Record<StatusTone, { bg: string; fg: string }> = {
  neutral: { bg: colors.line, fg: colors.inkMuted },
  info: { bg: colors.primarySoft, fg: colors.primary },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
};

/** Status is always text + colour, never colour alone (accessibility, AGENTS.md §9.4). */
export function StatusChip({ label, tone }: { label: string; tone: StatusTone }) {
  const t = TONES[tone];
  return (
    <View style={[styles.status, { backgroundColor: t.bg }]}>
      <AppText variant="caption" style={{ color: t.fg, fontWeight: "600" }}>
        {label}
      </AppText>
    </View>
  );
}

/** A white card; with `accent` it gets the clinic's colour stripe on the left. */
export function Card({
  children,
  accent,
  onPress,
  accessibilityLabel,
  style,
}: {
  children: ReactNode;
  accent?: string | undefined;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const body = (
    <>
      {accent ? <View style={[styles.stripe, { backgroundColor: accent }]} /> : null}
      <View style={styles.cardBody}>{children}</View>
      {onPress ? (
        <View style={styles.cardChevron}>
          <Ionicons name="chevron-forward" size={20} color={colors.inkFaint} />
        </View>
      ) : null}
    </>
  );
  if (!onPress) return <View style={[styles.card, style]}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.card,
        pressed && { backgroundColor: colors.primarySoft },
        style,
      ]}
    >
      {body}
    </Pressable>
  );
}

/** Selectable pill: time slots, days, categories, reasons. */
export function Chip({
  label,
  sublabel,
  selected,
  onPress,
  accent = colors.primary,
  disabled,
}: {
  label: string;
  sublabel?: string;
  selected?: boolean;
  onPress: () => void;
  accent?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected), disabled: Boolean(disabled) }}
      accessibilityLabel={sublabel ? `${label}, ${sublabel}` : label}
      style={({ pressed }) => [
        styles.chip,
        selected && { backgroundColor: accent, borderColor: accent },
        pressed && !selected && { backgroundColor: colors.primarySoft },
        disabled && { opacity: 0.4 },
      ]}
    >
      {sublabel ? (
        <AppText variant="caption" tone={selected ? "onPrimary" : "muted"}>
          {sublabel}
        </AppText>
      ) : null}
      <AppText variant="bodyStrong" tone={selected ? "onPrimary" : "ink"}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** Row with a label on the left and a value on the right, for summaries. */
export function InfoRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <View style={styles.info}>
      <AppText variant="caption" tone="muted" style={styles.infoLabel}>
        {label}
      </AppText>
      <AppText variant={strong ? "bodyStrong" : "body"} style={styles.infoValue}>
        {value}
      </AppText>
    </View>
  );
}

/** Small badge «Демо-данные» / «Требует метода API MyDoc» (AGENTS.md §7). */
export function Notice({
  tone = "info",
  icon = "information-circle-outline",
  title,
  body,
  onPress,
}: {
  tone?: StatusTone;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  body?: string;
  onPress?: () => void;
}) {
  const t = TONES[tone];
  const content = (
    <>
      <Ionicons name={icon} size={20} color={t.fg} />
      <View style={styles.noticeText}>
        <AppText variant="bodyStrong" style={{ color: t.fg }}>
          {title}
        </AppText>
        {body ? (
          <AppText variant="caption" tone="muted">
            {body}
          </AppText>
        ) : null}
      </View>
      {onPress ? <Ionicons name="chevron-forward" size={18} color={t.fg} /> : null}
    </>
  );
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${body ?? ""}`}
        style={({ pressed }) => [
          styles.notice,
          { backgroundColor: t.bg, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        {content}
      </Pressable>
    );
  }
  return (
    <View style={[styles.notice, { backgroundColor: t.bg }]} accessibilityRole="text">
      {content}
    </View>
  );
}

export function SectionTitle({ children, action }: { children: string; action?: ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="title3" accessibilityRole="header">
        {children}
      </AppText>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  status: {
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    paddingHorizontal: space.sm + 2,
    paddingVertical: space.xxs + 1,
  },
  // No overflow:hidden: it would clip the shadow on iOS; the stripe rounds its own corners.
  card: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow.card,
  },
  stripe: { width: 6, borderTopLeftRadius: radius.lg, borderBottomLeftRadius: radius.lg },
  cardBody: { flex: 1, padding: space.lg, gap: space.sm },
  cardChevron: { justifyContent: "center", paddingRight: space.md },
  chip: {
    minHeight: touch,
    minWidth: 76,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  info: { flexDirection: "row", gap: space.md, paddingVertical: space.xs },
  infoLabel: { width: 96, paddingTop: 3 },
  infoValue: { flex: 1 },
  notice: {
    flexDirection: "row",
    gap: space.sm,
    borderRadius: radius.md,
    padding: space.md,
    alignItems: "flex-start",
  },
  noticeText: { flex: 1, gap: space.xxs },
  section: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
