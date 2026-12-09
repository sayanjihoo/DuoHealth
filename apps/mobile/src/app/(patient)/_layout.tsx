import { Tabs } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useTranslation } from "react-i18next";
import { tabIcon } from "@/components/TabIcon";
import { tabScreenOptions } from "@/components/tabOptions";

export default function PatientTabs() {
  const { t } = useTranslation();
  return (
    <>
      <StatusBar style="light" />
      <Tabs screenOptions={tabScreenOptions}>
        <Tabs.Screen
          name="home"
          options={{ title: t("patient.tabs.home"), tabBarIcon: tabIcon("home-outline", "home") }}
        />
        <Tabs.Screen
          name="book"
          options={{
            title: t("patient.tabs.book"),
            tabBarIcon: tabIcon("add-circle-outline", "add-circle"),
          }}
        />
        <Tabs.Screen
          name="appointments"
          options={{
            title: t("patient.tabs.appointments"),
            tabBarIcon: tabIcon("calendar-outline", "calendar"),
          }}
        />
        <Tabs.Screen
          name="records"
          options={{
            title: t("patient.tabs.records"),
            tabBarIcon: tabIcon("document-text-outline", "document-text"),
          }}
        />
        <Tabs.Screen
          name="more"
          options={{ title: t("patient.tabs.more"), tabBarIcon: tabIcon("menu-outline", "menu") }}
        />
      </Tabs>
    </>
  );
}
