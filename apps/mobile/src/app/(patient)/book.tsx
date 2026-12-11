import { useRouter } from "expo-router";
import { AppText } from "@/components/AppText";
import { BookingWizard } from "@/components/BookingWizard";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { useMe } from "@/api/queries";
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
  const me = useMe();
  const phoneMasked = useSession((s) => s.me?.phoneMasked ?? null);
  const header = <ClinicRibbon purpose="booking" topInset={false} />;

  if (awaitingData(query) || awaitingData(me)) {
    return (
      <Screen header={header}>
        <LoadingState />
      </Screen>
    );
  }
  const error = query.error ?? me.error;
  if (!clinic || error) {
    return (
      <Screen header={header}>
        <AppText variant="title2" accessibilityRole="header">
          {tr("Запись к врачу")}
        </AppText>
        {error ? (
          <ErrorState
            error={error}
            onRetry={() => void Promise.all([query.refetch(), me.refetch()])}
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

  const hasCard = me.data?.memberships.some(
    (m) => m.clinicId === clinic.id && m.role === "patient",
  );
  return (
    <Screen header={header}>
      <BookingWizard
        clinic={clinic}
        initialBranchId={branch?.id ?? null}
        accent={accent}
        hasCard={Boolean(hasCard)}
        {...(query.data?.unavailableCount ? { refreshClinics: () => void query.refetch() } : {})}
        loginPhoneMasked={phoneMasked}
        canLinkCard={!(me.data?.demo && clinic.source === "mydoc")}
        onMine={() => router.dismissTo("/appointments")}
      />
    </Screen>
  );
}
