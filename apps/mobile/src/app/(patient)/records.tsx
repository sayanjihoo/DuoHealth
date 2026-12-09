import { useTranslation } from "react-i18next";
import { ComingSoon } from "@/components/ComingSoon";

export default function Records() {
  const { t } = useTranslation();
  return (
    <ComingSoon
      title={t("patient.tabs.records")}
      purpose="records"
      body="Приёмы и протоколы врачей из вашей карточки в выбранной клинике."
    />
  );
}
