import { useTranslation } from "react-i18next";
import type { ClinicsQuery } from "@mydoc/shared";
import { AppText } from "./AppText";
import { ClinicRibbon } from "./ClinicRibbon";
import { Screen } from "./Screen";
import { EmptyState } from "./States";

/** Placeholder for sections scheduled for the next build; keeps the clinic context visible. */
export function ComingSoon({
  title,
  body,
  purpose,
}: {
  title: string;
  body: string;
  purpose?: ClinicsQuery["purpose"];
}) {
  const { t } = useTranslation();
  return (
    <Screen header={purpose ? <ClinicRibbon purpose={purpose} /> : undefined}>
      <AppText variant="title2" accessibilityRole="header">
        {title}
      </AppText>
      <EmptyState title={t("common.soon")} body={body} />
    </Screen>
  );
}
