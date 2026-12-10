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
            title="Мои данные"
            detail="Карточка пациента в каждой клинике"
            onPress={() => router.push("/my-data")}
          />
          <ListRow
            title={t("profile.payments")}
            detail="История оплат и чеки по клиникам"
            onPress={() => router.push("/payments")}
          />
          <ListRow
            title={t("profile.bonuses")}
            detail="Баланс и начисления по клинике"
            onPress={() => router.push("/bonuses")}
          />
          <ListRow
            title={t("profile.waitlist")}
            detail="Ждать более раннее время у врача"
            onPress={() => router.push("/waitlist")}
          />
          <ListRow
            title={t("profile.notifications")}
            detail="Записи, переносы, отмены"
            onPress={() => router.push("/notifications")}
          />
          <ListRow
            title="Настройки уведомлений"
            detail="Push на этом телефоне и по каким событиям"
            onPress={() => router.push("/notification-settings")}
          />
        </>
      }
    />
  );
}
