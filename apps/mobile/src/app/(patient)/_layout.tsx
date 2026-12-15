import { Stack } from "expo-router";
import { webHeaderBack } from "@/components/HeaderBack";
import { colors, fonts } from "@/theme/tokens";
import { tr } from "@/i18n/tr";

/** Patient area: tabs plus detail screens opened on top of them. */
export default function PatientStack() {
  return (
    <Stack
      screenOptions={{
        ...webHeaderBack("/home"),
        headerShown: true,
        headerBackTitle: tr("Назад"),
        headerTintColor: colors.primary,
        headerTitleStyle: { fontFamily: fonts.semibold, color: colors.ink },
        headerStyle: { backgroundColor: colors.paper },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.paper },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="book" options={{ title: tr("Запись к врачу") }} />
      <Stack.Screen name="booking-assistant" options={{ title: tr("Подобрать время") }} />
      <Stack.Screen name="lab-assistant" options={{ title: tr("Пояснить анализ") }} />
      <Stack.Screen name="appointment/[clinicId]/[id]" options={{ title: tr("Запись") }} />
      <Stack.Screen name="reschedule/[clinicId]/[id]" options={{ title: tr("Перенос записи") }} />
      <Stack.Screen name="visit/[clinicId]/[id]" options={{ title: tr("Приём") }} />
      <Stack.Screen name="payments" options={{ title: tr("Платежи и чеки") }} />
      <Stack.Screen name="notifications" options={{ title: tr("Уведомления") }} />
      <Stack.Screen name="notification-settings" options={{ title: tr("Настройки уведомлений") }} />
      <Stack.Screen name="waitlist" options={{ title: tr("Лист ожидания") }} />
      <Stack.Screen name="bonuses" options={{ title: tr("Бонусы") }} />
      <Stack.Screen name="my-data" options={{ title: tr("Мои данные") }} />
    </Stack>
  );
}
