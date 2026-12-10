import { Tabs } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useTranslation } from "react-i18next";
import { tabIcon } from "@/components/TabIcon";
import { tabScreenOptions } from "@/components/tabOptions";

export default function DoctorTabs() {
  const { t } = useTranslation();
  return (
    <>
      <StatusBar style="light" />
      <Tabs screenOptions={tabScreenOptions}>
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
