import { Ionicons } from "@expo/vector-icons";
import { Tabs, useRouter } from "expo-router";
import { Pressable } from "react-native";
import { tr } from "@/i18n/tr";
import { fonts } from "@/theme/tokens";
import { ticketColors } from "@/components/VisitTicket";

function TicketBack() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr("К талону")}
      onPress={() => router.navigate("/home")}
      style={{ paddingHorizontal: 16, minHeight: 44, justifyContent: "center" }}
    >
      <Ionicons name="arrow-back" color={ticketColors.ink} size={24} />
    </Pressable>
  );
}

export const unstable_settings = { initialRouteName: "home" };

export default function PatientNavigation() {
  return (
    <Tabs
      backBehavior="initialRoute"
      tabBar={() => null}
      screenOptions={{
        headerStyle: { backgroundColor: ticketColors.paper },
        headerTitleStyle: { fontFamily: fonts.semibold, color: ticketColors.ink },
        headerShadowVisible: false,
        headerLeft: () => <TicketBack />,
        sceneStyle: { backgroundColor: ticketColors.paper },
      }}
    >
      <Tabs.Screen name="home" options={{ headerShown: false }} />
      <Tabs.Screen name="appointments" options={{ title: tr("Мои записи") }} />
      <Tabs.Screen name="records" options={{ title: tr("Медкарта") }} />
      <Tabs.Screen name="more" options={{ title: tr("Ещё") }} />
    </Tabs>
  );
}
