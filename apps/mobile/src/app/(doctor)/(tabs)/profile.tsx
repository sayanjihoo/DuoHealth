import { useRouter } from "expo-router";
import { ListRow } from "@/components/ListRow";
import { ProfileView } from "@/components/ProfileView";
import { tr } from "@/i18n/tr";

export default function DoctorProfile() {
  const router = useRouter();
  return (
    <ProfileView
      extraRows={
        <ListRow
          title={tr("Настройки уведомлений")}
          detail={tr("Push о переносах и отменах в расписании")}
          onPress={() => router.push("/d/notification-settings")}
        />
      }
    />
  );
}
