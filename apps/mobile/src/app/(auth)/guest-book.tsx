import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { BookingScope, usePublicClinics } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { BookingWizard } from "@/components/BookingWizard";
import { Chip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { clinicAccent, space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/**
 * Booking without an account, from the first screen (ТЗ 2.4): clinic → the same wizard as in the
 * cabinet, with the first-visit form. Nothing of the patient is read or kept on the phone.
 */
export default function GuestBook() {
  const router = useRouter();
  const query = usePublicClinics();
  const clinics = query.data?.clinics ?? [];
  const [clinicId, setClinicId] = useState<string | null>(null);
  const clinic = clinics.find((c) => c.id === clinicId) ?? clinics[0] ?? null;
  const order = clinics.map((c) => c.id);

  if (awaitingData(query)) {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  if (query.error || !clinic) {
    return (
      <Screen>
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
        intro={
          <View style={styles.head}>
            <AppText variant="title2" accessibilityRole="header">
              {tr("Запись без аккаунта")}
            </AppText>
            <AppText variant="caption" tone="muted">
              {tr(
                "Выберите клинику. Если вы уже лечились в ней, запись добавится в вашу карточку.",
              )}
            </AppText>
            {clinics.length > 1 ? (
              <View style={styles.chips}>
                {clinics.map((c) => (
                  <Chip
                    key={c.id}
                    label={c.source === "mock" ? tr("{{name}} · демо", { name: c.name }) : c.name}
                    selected={c.id === clinic.id}
                    onPress={() => setClinicId(c.id)}
                  />
                ))}
              </View>
            ) : null}
          </View>
        }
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
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
