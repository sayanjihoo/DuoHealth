import { Modal, StyleSheet, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSession } from "@/state/session";
import { colors, radius, space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Button } from "./Button";

/** Refresh failed (ТЗ 10.7): explain and send the person to sign in again. */
export function SessionExpiredModal() {
  const { t } = useTranslation();
  const status = useSession((s) => s.status);
  const signOut = useSession((s) => s.signOut);
  const queryClient = useQueryClient();
  return (
    <Modal visible={status === "expired"} transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityRole="alert">
          <AppText variant="title2">{t("session.expiredTitle")}</AppText>
          <AppText variant="body" tone="muted">
            {t("session.expiredBody")}
          </AppText>
          <Button
            title={t("session.signInAgain")}
            onPress={() => {
              queryClient.clear();
              void signOut();
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(19,36,44,0.5)",
    justifyContent: "center",
    padding: space.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.xl,
    gap: space.md,
  },
});
