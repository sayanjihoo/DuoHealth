import { useTranslation } from "react-i18next";
import { ComingSoon } from "@/components/ComingSoon";

export default function Book() {
  const { t } = useTranslation();
  return (
    <ComingSoon
      title={t("patient.tabs.book")}
      purpose="booking"
      body="Клиника, филиал, услуга, врач, дата и время — запись сохранится в МИС клиники."
    />
  );
}
