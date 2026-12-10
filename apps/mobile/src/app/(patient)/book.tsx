import { useRouter } from "expo-router";
import { AppText } from "@/components/AppText";
import { BookingWizard } from "@/components/BookingWizard";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { useClinics } from "@/api/queries";
import { useSession } from "@/state/session";
import { useActiveClinic } from "@/state/useActiveClinic";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/**
 * «Записаться» in the cabinet (ТЗ 4.2). Every clinic with online booking is in the ribbon: where
 * the patient has a card, booking goes by the card; in a new clinic the wizard asks for the
 * first-visit form, and the new card joins the cabinet (ТЗ 2.4).
 */
export default function Book() {
  const router = useRouter();
  const { clinic, branch, accent, query } = useActiveClinic("booking");
  const records = useClinics("records");
  const phoneMasked = useSession((s) => s.me?.phoneMasked ?? null);
  const header = <ClinicRibbon purpose="booking" topInset={false} />;

  if (awaitingData(query) || awaitingData(records)) {
    return (
      <Screen header={header}>
        <LoadingState />
      </Screen>
    );
  }
  const error = query.error ?? records.error;
  if (!clinic || error) {
    return (
      <Screen header={header}>
        <AppText variant="title2" accessibilityRole="header">
          {tr("Запись к врачу")}
        </AppText>
        {error ? (
          <ErrorState
            error={error}
            onRetry={() => void Promise.all([query.refetch(), records.refetch()])}
          />
        ) : (
          <EmptyState
            title={tr("Нет клиник с онлайн-записью")}
            body={tr(
              "Ни одна подключённая клиника сейчас не принимает онлайн-запись. Позвоните в клинику.",
            )}
          />
        )}
      </Screen>
    );
  }

  const hasCard = (records.data ?? []).some((c) => c.id === clinic.id);
  return (
    <Screen header={header}>
      <BookingWizard
        clinic={clinic}
        initialBranchId={branch?.id ?? null}
        accent={accent}
        hasCard={hasCard}
        loginPhoneMasked={phoneMasked}
        onMine={() => router.dismissTo("/appointments")}
      />
    </Screen>
  );
}
