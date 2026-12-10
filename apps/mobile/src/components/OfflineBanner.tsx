import { useNetworkState } from "expo-network";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { tr } from "@/i18n/tr";
import { useOffline } from "@/lib/network";
import { colors, space } from "@/theme/tokens";
import { AppText } from "./AppText";

/**
 * «Нет интернета» while the phone has no network or says the internet is unreachable (unknown =
 * no banner); then «Связь восстановлена» for a few seconds while the screens reload.
 */
export function OfflineBanner() {
  const { t } = useTranslation();
  const offline = useOffline();
  const network = useNetworkState();
  const down = offline || network.isInternetReachable === false;
  const [restored, setRestored] = useState(false);
  const wasDown = useRef(down);

  useEffect(() => {
    const cameBack = wasDown.current && !down;
    wasDown.current = down;
    if (!cameBack) {
      setRestored(false);
      return;
    }
    setRestored(true);
    const timer = setTimeout(() => setRestored(false), 3000);
    return () => clearTimeout(timer);
  }, [down]);

  if (down) {
    return (
      <View style={[styles.banner, styles.offline]} accessibilityRole="alert">
        <AppText variant="label" style={{ color: colors.warning }}>
          {t("common.offline")}
        </AppText>
      </View>
    );
  }
  if (restored) {
    return (
      <View style={[styles.banner, styles.online]} accessibilityLiveRegion="polite">
        <AppText variant="label" tone="success">
          {tr("Связь восстановлена")}
        </AppText>
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  banner: { paddingHorizontal: space.lg, paddingVertical: space.sm },
  offline: { backgroundColor: colors.warningSoft },
  online: { backgroundColor: colors.successSoft },
});
