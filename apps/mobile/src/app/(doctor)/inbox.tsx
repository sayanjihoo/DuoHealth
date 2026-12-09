import { useTranslation } from "react-i18next";
import { ComingSoon } from "@/components/ComingSoon";

export default function Inbox() {
  const { t } = useTranslation();
  return (
    <ComingSoon
      title={t("doctor.tabs.inbox")}
      body="Новые записи, переносы и отмены по вашим клиникам — из ленты изменений MyDoc."
    />
  );
}
