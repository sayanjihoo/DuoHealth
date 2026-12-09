import { useState } from "react";
import { useTranslation } from "react-i18next";
import { todayInMyDoc } from "@mydoc/shared";
import { AppText } from "@/components/AppText";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { DayStrip, describeDay } from "@/components/DayStrip";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState } from "@/components/States";
import { useActiveClinic } from "@/state/useActiveClinic";

/** ТЗ 5.1: schedule by day, clinic and branch. Appointments list arrives in the next build. */
export default function Schedule() {
  const { t } = useTranslation();
  const [day, setDay] = useState(todayInMyDoc());
  const { query, clinics, accent } = useActiveClinic("records");
  const { weekday, date, month } = describeDay(day);

  return (
    <Screen
      header={<ClinicRibbon />}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      <DayStrip value={day} onChange={setDay} {...(accent ? { accent } : {})} />
      <AppText variant="title2" accessibilityRole="header">
        {day === todayInMyDoc() ? t("doctor.today") : weekday}, {date} {month}
      </AppText>
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.isSuccess && clinics.length === 0 ? (
        <EmptyState title={t("doctor.noClinics")} />
      ) : null}
      <EmptyState
        title={t("common.soon")}
        body="Записи пациентов на выбранный день: время, длительность, услуга, пациент и статус — из журнала MyDoc."
      />
    </Screen>
  );
}
