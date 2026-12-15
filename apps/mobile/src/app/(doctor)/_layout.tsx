import { Stack } from "expo-router";
import { webHeaderBack } from "@/components/HeaderBack";
import { colors, fonts } from "@/theme/tokens";
import { tr } from "@/i18n/tr";

/** Doctor area: tabs plus visit, patient and protocol screens on top of them. */
export default function DoctorStack() {
  return (
    <Stack
      screenOptions={{
        ...webHeaderBack("/schedule"),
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
      <Stack.Screen name="d/visit/[clinicId]/[id]" options={{ title: tr("Приём") }} />
      <Stack.Screen name="d/patient/[clinicId]/[id]" options={{ title: tr("Карточка пациента") }} />
      <Stack.Screen name="d/protocol/[clinicId]/[id]" options={{ title: tr("Протокол") }} />
      <Stack.Screen
        name="d/documents/[clinicId]/[id]"
        options={{ title: tr("Документы приёма") }}
      />
      <Stack.Screen
        name="d/notification-settings"
        options={{ title: tr("Настройки уведомлений") }}
      />
    </Stack>
  );
}
