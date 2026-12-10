import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ListRow } from "@/components/ListRow";
import { ProfileView } from "@/components/ProfileView";

export default function More() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <ProfileView
      extraRows={
        <>
          <ListRow
            title={t("profile.payments")}
            detail="История оплат и чеки по клиникам"
            onPress={() => router.push("/payments")}
          />
          <ListRow title={t("profile.bonuses")} detail="Требует метода API MyDoc" disabled />
          <ListRow title={t("profile.waitlist")} detail={t("common.soon")} disabled />
          <ListRow title={t("profile.notifications")} detail={t("common.soon")} disabled />
        </>
      }
    />
  );
}
