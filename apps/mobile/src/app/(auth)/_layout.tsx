import { Stack } from "expo-router";
import { webHeaderBack } from "@/components/HeaderBack";
import { colors, fonts } from "@/theme/tokens";
import { tr } from "@/i18n/tr";

export default function AuthLayout() {
  return (
    <Stack
      screenOptions={{
        ...webHeaderBack("/guest-book"),
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.paper },
        headerTintColor: colors.primary,
        headerTitleStyle: { fontFamily: fonts.semibold, color: colors.ink },
        headerBackButtonDisplayMode: "minimal",
        headerBackTitle: tr("Назад"),
        contentStyle: { backgroundColor: colors.paper },
      }}
    >
      <Stack.Screen name="welcome" options={{ headerShown: false }} />
      <Stack.Screen name="patient-login" options={{ title: "" }} />
      <Stack.Screen name="doctor-login" options={{ title: "" }} />
      <Stack.Screen name="guest-book" options={{ headerShown: false }} />
    </Stack>
  );
}
