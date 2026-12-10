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
