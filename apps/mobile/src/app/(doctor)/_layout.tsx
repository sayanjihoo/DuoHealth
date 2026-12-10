import { Stack } from "expo-router";
import { colors, fonts } from "@/theme/tokens";

/** Doctor area: tabs plus visit, patient and protocol screens on top of them. */
export default function DoctorStack() {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerBackTitle: "Назад",
        headerTintColor: colors.primary,
        headerTitleStyle: { fontFamily: fonts.semibold, color: colors.ink },
        headerStyle: { backgroundColor: colors.paper },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.paper },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="d/visit/[clinicId]/[id]" options={{ title: "Приём" }} />
      <Stack.Screen name="d/patient/[clinicId]/[id]" options={{ title: "Карточка пациента" }} />
      <Stack.Screen name="d/protocol/[clinicId]/[id]" options={{ title: "Протокол" }} />
      <Stack.Screen name="d/notification-settings" options={{ title: "Настройки уведомлений" }} />
    </Stack>
  );
}
