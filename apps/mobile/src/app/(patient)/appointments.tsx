import { useTranslation } from "react-i18next";
import { ComingSoon } from "@/components/ComingSoon";

export default function Appointments() {
  const { t } = useTranslation();
  return (
    <ComingSoon
      title={t("patient.myAppointments")}
      purpose="records"
      body="Предстоящие и прошедшие записи с адресом филиала, статусом, переносом и отменой."
    />
  );
}
