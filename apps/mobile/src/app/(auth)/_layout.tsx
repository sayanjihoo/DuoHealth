import { Stack } from "expo-router";
import { colors, fonts } from "@/theme/tokens";

export default function AuthLayout() {
  return (
    <Stack
      screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.paper },
        headerTintColor: colors.primary,
        headerTitleStyle: { fontFamily: fonts.semibold, color: colors.ink },
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: colors.paper },
      }}
    >
      <Stack.Screen name="welcome" options={{ headerShown: false }} />
      <Stack.Screen name="patient-login" options={{ title: "" }} />
      <Stack.Screen name="doctor-login" options={{ title: "" }} />
      <Stack.Screen name="guest-book" options={{ title: "Запись к врачу" }} />
    </Stack>
  );
}
