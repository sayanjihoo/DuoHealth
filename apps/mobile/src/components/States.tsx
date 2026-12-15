import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { isApiError } from "@/lib/api";
import { useOffline } from "@/lib/network";
import { colors, radius, space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { tr } from "@/i18n/tr";

export function LoadingState({ label }: { label?: string }) {
  const { t } = useTranslation();
  // Offline, queries wait for the network (lib/network.ts): say so instead of spinning.
  const offline = useOffline();
  if (offline) {
    return (
      <View style={styles.center} accessibilityLiveRegion="polite">
        <Ionicons name="cloud-offline-outline" size={28} color={colors.inkMuted} />
        <AppText variant="body" tone="muted" style={styles.centerText}>
          {tr("Нет интернета. Загрузим, как только связь появится.")}
        </AppText>
      </View>
    );
  }
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.primary} />
      <AppText variant="caption" tone="muted">
        {label ?? t("common.loading")}
      </AppText>
    </View>
  );
}

/** Says what went wrong (the server's Russian message) and offers retry when it can help. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const message = isApiError(error) ? error.message : tr("Не удалось загрузить данные.");
  const retryable = isApiError(error) ? error.retryable : true;
  return (
    <View style={[styles.block, { backgroundColor: colors.dangerSoft }]} accessibilityRole="alert">
      <AppText variant="bodyStrong" style={{ color: colors.danger }}>
        {message}
      </AppText>
      {onRetry && retryable ? (
        <Button title={t("common.retry")} variant="secondary" onPress={onRetry} />
      ) : null}
    </View>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: { title: string; onPress: () => void };
}) {
  return (
    <View
      style={[
        styles.block,
        { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
      ]}
    >
      <AppText variant="title3">{title}</AppText>
      {body ? (
        <AppText variant="body" tone="muted">
          {body}
        </AppText>
      ) : null}
      {action ? <Button title={action.title} onPress={action.onPress} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", gap: space.sm, paddingVertical: space.xxl },
  centerText: { textAlign: "center" },
  block: { borderRadius: radius.lg, padding: space.lg, gap: space.md },
});

/**
 * A section the MyDoc API has no method for (AGENTS.md §7): says so plainly, says what will
 * appear once the method exists, and offers a way back. Never shows sample content.
 */
export function UnavailableState({
  icon,
  title,
  body,
  expected,
  action,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  body: string;
  expected: string;
  action?: { title: string; onPress: () => void };
}) {
  return (
    <View style={unavailable.card}>
      <View style={unavailable.head}>
        <View style={unavailable.glyph}>
          <Ionicons name={icon} size={28} color={colors.primary} />
        </View>
        <View style={unavailable.badge}>
          <Ionicons name="lock-closed-outline" size={14} color={colors.warning} />
          <AppText variant="caption" style={unavailable.badgeText}>
            {tr("Нет метода в API MyDoc")}
          </AppText>
        </View>
      </View>
      <View style={{ gap: space.xs }}>
        <AppText variant="title2">{title}</AppText>
        <AppText variant="body" tone="muted">
          {body}
        </AppText>
      </View>
      <View style={unavailable.expected}>
        <AppText variant="label" tone="muted">
          {tr("Что появится, когда MyDoc добавит метод")}
        </AppText>
        <AppText variant="body">{expected}</AppText>
      </View>
      {action ? <Button variant="secondary" title={action.title} onPress={action.onPress} /> : null}
    </View>
  );
}

const unavailable = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.lg,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  glyph: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingVertical: space.xxs + 1,
    borderRadius: radius.pill,
    backgroundColor: colors.warningSoft,
    flexShrink: 1,
  },
  badgeText: { color: colors.warning, fontWeight: "600" },
  expected: {
    gap: space.xs,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.sunken,
  },
});
