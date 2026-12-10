import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { TextSizeButton } from "@/components/TextSizeSwitch";
import { clinicAccents, colors, radius, space } from "@/theme/tokens";

/**
 * First screen. The stack of coloured ribbons previews the core idea — one app, many clinics,
 * each in its own colour — before the person has seen any data.
 */
export default function Welcome() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // Scrolls only when it must: large text on a small phone.
  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.root,
        { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.lg },
      ]}
    >
      <View
        style={styles.ribbons}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      >
        {clinicAccents.slice(0, 4).map((color, i) => (
          <View
            key={color}
            style={[styles.ribbon, { backgroundColor: color, width: `${92 - i * 14}%` }]}
          />
        ))}
      </View>

      <View style={styles.copy}>
        <AppText variant="title1" accessibilityRole="header" style={styles.wordmark}>
          {t("welcome.title")}
        </AppText>
        <AppText variant="body" tone="muted">
          {t("welcome.subtitle")}
        </AppText>
      </View>

      <View style={styles.actions}>
        <View style={styles.settings}>
          <View style={styles.flex}>
            <LanguageSwitch label={false} />
          </View>
          <TextSizeButton />
        </View>
        <Button title={t("welcome.patient")} onPress={() => router.push("/patient-login")} />
        <Button
          title={t("welcome.doctor")}
          variant="secondary"
          onPress={() => router.push("/doctor-login")}
        />
        <Button
          title={t("welcome.firstVisit")}
          variant="quiet"
          onPress={() => router.push("/guest-book")}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.paper },
  root: {
    flexGrow: 1,
    paddingHorizontal: space.xl,
    justifyContent: "space-between",
    gap: space.xl,
  },
  ribbons: { gap: space.sm, marginTop: space.xl },
  ribbon: {
    height: 22,
    borderTopRightRadius: radius.pill,
    borderBottomRightRadius: radius.pill,
    marginLeft: -space.xl,
  },
  copy: { gap: space.md },
  wordmark: { fontSize: 52, lineHeight: 56, letterSpacing: -1.5 },
  actions: { gap: space.md },
  settings: { flexDirection: "row", alignItems: "center", gap: space.sm },
  flex: { flex: 1 },
});
