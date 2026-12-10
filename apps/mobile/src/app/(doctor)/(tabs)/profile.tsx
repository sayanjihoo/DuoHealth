import { useRouter } from "expo-router";
import { ListRow } from "@/components/ListRow";
import { ProfileView } from "@/components/ProfileView";

export default function DoctorProfile() {
  const router = useRouter();
  return (
    <ProfileView
      extraRows={
        <ListRow
          title="Настройки уведомлений"
          detail="Push о переносах и отменах в расписании"
          onPress={() => router.push("/d/notification-settings")}
        />
      }
    />
  );
}
