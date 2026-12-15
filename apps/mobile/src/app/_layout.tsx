import "@/i18n";
import {
  GolosText_400Regular,
  GolosText_500Medium,
  GolosText_600SemiBold,
  GolosText_700Bold,
  useFonts,
} from "@expo-google-fonts/golos-text";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { isRunningInExpoGo } from "expo";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { Fragment, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { authApi } from "@/api/queries";
import { AppFrame } from "@/components/AppFrame";
import { PushBridge } from "@/components/PushBridge";
import { SessionExpiredModal } from "@/components/SessionExpiredModal";
import { restoreLanguage } from "@/i18n/language";
import { isApiError, refreshSession } from "@/lib/api";
import { configureNetwork } from "@/lib/network";
import { configurePush } from "@/lib/push";
import { useSession } from "@/state/session";
import { restoreTextSize } from "@/state/textSize";
import { colors } from "@/theme/tokens";

void SplashScreen.preventAutoHideAsync();
configurePush();
configureNetwork();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Retry only what the server marked as retryable (network, MyDoc busy), at most twice.
      retry: (count, error) => (isApiError(error) ? error.retryable : true) && count < 2,
      staleTime: 30_000,
      // Medical data stays in memory only and is dropped soon after leaving a screen.
      gcTime: 5 * 60_000,
    },
    // An action pressed offline fails at once with «Нет связи…» instead of a spinner that waits
    // for the network; repeating it is safe (Idempotency-Key).
    mutations: { networkMode: "always" },
  },
});

/** Restores the session from the refresh token in SecureStore. */
function useBootstrap() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { restore, signOut } = useSession.getState();
      await Promise.all([restoreLanguage(), restoreTextSize()]);
      try {
        if (await refreshSession()) {
          const me = await authApi.me();
          if (!cancelled) restore(me);
        } else {
          await signOut();
        }
      } catch {
        await signOut();
      } finally {
        if (!cancelled) setDone(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return done;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    GolosText_400Regular,
    GolosText_500Medium,
    GolosText_600SemiBold,
    GolosText_700Bold,
  });
  const booted = useBootstrap();
  // A new language re-creates the screens: texts are read when a screen renders.
  const { i18n } = useTranslation();
  const status = useSession((s) => s.status);
  const role = useSession((s) => s.me?.activeRole);
  const ready = (fontsLoaded || Boolean(fontError)) && booted;

  useEffect(
    () =>
      useSession.subscribe((state, previous) => {
        if (
          previous.me &&
          (state.status !== "signedIn" ||
            state.me?.userId !== previous.me.userId ||
            state.me?.activeRole !== previous.me.activeRole)
        )
          queryClient.clear();
      }),
    [],
  );

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;

  const inside = status === "signedIn" || status === "expired";

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <AppFrame>
        <Fragment key={i18n.language}>
          <Stack
            screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }}
          >
            <Stack.Screen name="index" />
            <Stack.Protected guard={!inside}>
              <Stack.Screen name="(auth)" />
            </Stack.Protected>
            <Stack.Protected guard={inside}>
              <Stack.Screen name="consent" options={{ gestureEnabled: false }} />
              <Stack.Screen name="choose-role" options={{ gestureEnabled: false }} />
            </Stack.Protected>
            <Stack.Protected guard={inside && role === "patient"}>
              <Stack.Screen name="(patient)" />
            </Stack.Protected>
            <Stack.Protected guard={inside && role === "doctor"}>
              <Stack.Screen name="(doctor)" />
            </Stack.Protected>
          </Stack>
        </Fragment>
        </AppFrame>
        <SessionExpiredModal />
        {isRunningInExpoGo() ? null : <PushBridge />}
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
