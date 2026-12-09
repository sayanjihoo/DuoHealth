import { useNetworkState } from "expo-network";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { colors, space } from "@/theme/tokens";
import { AppText } from "./AppText";

/** Shown only when the OS says the internet is unreachable (unknown = no banner). */
export function OfflineBanner() {
  const { t } = useTranslation();
  const network = useNetworkState();
  if (network.isInternetReachable !== false) return null;
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <AppText variant="label" style={{ color: colors.warning }}>
        {t("common.offline")}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.warningSoft,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
});
