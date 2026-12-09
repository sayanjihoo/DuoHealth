import { useTranslation } from "react-i18next";
import { ListRow } from "@/components/ListRow";
import { ProfileView } from "@/components/ProfileView";

export default function More() {
  const { t } = useTranslation();
  return (
    <ProfileView
      extraRows={
        <>
          <ListRow title={t("profile.payments")} detail={t("common.soon")} disabled />
          <ListRow title={t("profile.bonuses")} detail={t("common.soon")} disabled />
          <ListRow title={t("profile.waitlist")} detail={t("common.soon")} disabled />
          <ListRow title={t("profile.notifications")} detail={t("common.soon")} disabled />
        </>
      }
    />
  );
}
