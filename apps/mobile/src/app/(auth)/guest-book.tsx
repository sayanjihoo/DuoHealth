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
import { clinicAccent, space } from "@/theme/tokens";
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
      <AppText variant="title2" accessibilityRole="header">
        {tr("Клиники и запись")}
      </AppText>
      <View style={styles.settings}>
        <View style={styles.language}>
          <LanguageSwitch label={false} />
        </View>
        <TextSizeButton />
      </View>
      <Button
        title={t("welcome.patient")}
        variant="secondary"
        onPress={() => router.push("/patient-login")}
      />
      <Button
        title={t("welcome.doctor")}
        variant="quiet"
        onPress={() => router.push("/doctor-login")}
      />
      {clinics.length > 1 ? (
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
  head: { gap: space.sm },
  settings: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  language: { flex: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
