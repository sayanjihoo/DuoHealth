import { Stack } from "expo-router";
import { colors, fonts } from "@/theme/tokens";

/** Patient area: tabs plus detail screens opened on top of them. */
export default function PatientStack() {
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
      <Stack.Screen name="book" options={{ title: "Запись к врачу" }} />
      <Stack.Screen name="appointment/[clinicId]/[id]" options={{ title: "Запись" }} />
      <Stack.Screen name="reschedule/[clinicId]/[id]" options={{ title: "Перенос записи" }} />
      <Stack.Screen name="visit/[clinicId]/[id]" options={{ title: "Приём" }} />
      <Stack.Screen name="payments" options={{ title: "Платежи и чеки" }} />
      <Stack.Screen name="notifications" options={{ title: "Уведомления" }} />
      <Stack.Screen name="notification-settings" options={{ title: "Настройки уведомлений" }} />
      <Stack.Screen name="waitlist" options={{ title: "Лист ожидания" }} />
      <Stack.Screen name="bonuses" options={{ title: "Бонусы" }} />
      <Stack.Screen name="my-data" options={{ title: "Мои данные" }} />
    </Stack>
  );
}
