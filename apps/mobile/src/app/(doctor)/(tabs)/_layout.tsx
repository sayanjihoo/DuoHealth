import { Tabs } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useTranslation } from "react-i18next";
import { tabIcon } from "@/components/TabIcon";
import { doctorTabScreenOptions } from "@/components/tabOptions";
import { useInbox } from "@/api/inbox";

export default function DoctorTabs() {
  const { t } = useTranslation();
  const unread = useInbox().data?.unread ?? 0;
  return (
    <>
      <StatusBar style="light" />
      <Tabs screenOptions={doctorTabScreenOptions}>
        <Tabs.Screen
          name="schedule"
          options={{
            title: t("doctor.tabs.schedule"),
            tabBarIcon: tabIcon("calendar-outline", "calendar"),
          }}
        />
        <Tabs.Screen
          name="inbox"
          options={{
            title: t("doctor.tabs.inbox"),
            tabBarIcon: tabIcon("notifications-outline", "notifications"),
            tabBarBadge: unread > 0 ? unread : undefined,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: t("doctor.tabs.profile"),
            tabBarIcon: tabIcon("person-circle-outline", "person-circle"),
          }}
        />
      </Tabs>
    </>
  );
}
