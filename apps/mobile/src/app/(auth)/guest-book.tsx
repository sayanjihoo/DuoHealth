import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { BookingScope, usePublicClinics } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { BookingWizard } from "@/components/BookingWizard";
import { Button } from "@/components/Button";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { Chip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { TextSizeButton } from "@/components/TextSizeSwitch";
import Ionicons from "@expo/vector-icons/Ionicons";
import { clinicAccent, colors, radius, shadow, space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/**
 * Signed-out entry point. The catalog is public, and the cabinet still requires sign-in.
 */
export default function GuestBook() {
  const router = useRouter();
  const { t } = useTranslation();
  const query = usePublicClinics();
  const clinics = query.data?.clinics ?? [];
  const [clinicId, setClinicId] = useState<string | null>(null);
  const clinic = clinics.find((c) => c.id === clinicId) ?? clinics[0] ?? null;
  const order = clinics.map((c) => c.id);
  const intro = (
    <View style={styles.head}>
      <View style={styles.hero}>
        <View style={styles.brandRow}>
          <View style={styles.brand}>
            <View style={styles.logo}>
              <Ionicons name="medkit" size={18} color={colors.onPrimary} />
            </View>
            <AppText variant="title3">{t("welcome.title")}</AppText>
          </View>
          <View style={styles.settings}>
            <View style={styles.language}>
              <LanguageSwitch label={false} />
            </View>
            <TextSizeButton />
          </View>
        </View>
        <AppText variant="title1" accessibilityRole="header" style={styles.title}>
          {tr("Клиники и запись")}
        </AppText>
        <AppText tone="muted">{t("welcome.subtitle")}</AppText>
        <View style={styles.logins}>
          <View style={styles.login}>
            <Button
              title={t("welcome.patient")}
              variant="secondary"
              onPress={() => router.push("/patient-login")}
            />
          </View>
          <View style={styles.login}>
            <Button
              title={t("welcome.doctor")}
              variant="quiet"
              onPress={() => router.push("/doctor-login")}
            />
          </View>
        </View>
      </View>
      {clinics.length > 1 ? (
        <View style={styles.clinics}>
          <AppText variant="label" tone="muted">
            {tr("Клиника")}
          </AppText>
          <View style={styles.chips}>
            {clinics.map((c) => (
              <Chip
                key={c.id}
                label={c.source === "mock" ? tr("{{name}} · демо", { name: c.name }) : c.name}
                selected={c.id === clinic?.id}
                onPress={() => setClinicId(c.id)}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );

  if (awaitingData(query)) {
    return (
      <Screen>
        {intro}
        <LoadingState />
      </Screen>
    );
  }
  if (query.error || !clinic) {
    return (
      <Screen>
        {intro}
        {query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <EmptyState title={tr("Нет клиник с онлайн-записью")} body={tr("Позвоните в клинику.")} />
        )}
      </Screen>
    );
  }

  return (
    <BookingScope.Provider value="guest">
      <BookingWizard
        intro={intro}
        clinic={clinic}
        initialBranchId={null}
        accent={clinicAccent(clinic.id, order)}
        hasCard={false}
        {...(query.data?.unavailableCount ? { refreshClinics: () => void query.refetch() } : {})}
        loginPhoneMasked={null}
        mineTitle={tr("Войти в приложение")}
        onMine={() => router.replace("/patient-login")}
      />
    </BookingScope.Provider>
  );
}

const styles = StyleSheet.create({
  head: { gap: space.lg },
  hero: {
    gap: space.md,
    padding: space.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow.card,
  },
  brandRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  brand: { flexDirection: "row", alignItems: "center", gap: space.sm },
  logo: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { marginTop: space.xs },
  settings: { flexDirection: "row", gap: space.sm, alignItems: "center", minWidth: 260, flexGrow: 1, maxWidth: 380 },
  language: { flex: 1 },
  logins: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.xs },
  login: { flexGrow: 1, flexBasis: 220 },
  clinics: { gap: space.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
