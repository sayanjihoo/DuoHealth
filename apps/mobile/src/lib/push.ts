import { isRunningInExpoGo } from "expo";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { Platform } from "react-native";
import { N_, tr } from "@/i18n/tr";

/**
 * Push on iOS and Android (ТЗ 8.2) through Expo: the phone gets an Expo push token, the gateway
 * keeps it for the current session and sends only neutral texts. Works in installed builds
 * (APK, TestFlight, dev client) — not in Expo Go and not on the web (see push.web.ts).
 */

export type PushPermission =
  | { kind: "unsupported"; reason: string }
  | { kind: "denied" }
  | { kind: "undetermined" }
  | { kind: "granted" };

export interface PushToken {
  token: string;
  platform: "ios" | "android";
}

/** What a push carries besides the neutral text (see gateway notifications/push.ts). */
export interface PushData {
  inboxId?: string;
  role?: string;
  kind?: string;
}

/** Keep in step with ANDROID_CHANNEL_ID on the gateway. */
const ANDROID_CHANNEL_ID = "default";

const NO_PROJECT = N_(
  "Сборка без идентификатора проекта EAS — push недоступны. Входящие в приложении работают.",
);
const EXPO_GO = N_("В Expo Go push недоступны. Входящие в приложении работают.");

function easProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

/** Called once at start: a push that arrives while the app is open shows as a banner. */
export function configurePush(): void {
  if (isRunningInExpoGo()) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function pushPermission(): Promise<PushPermission> {
  if (isRunningInExpoGo()) return { kind: "unsupported", reason: EXPO_GO };
  if (!easProjectId()) return { kind: "unsupported", reason: NO_PROJECT };
  const { status } = await Notifications.getPermissionsAsync();
  if (status === "granted") return { kind: "granted" };
  return status === "denied" ? { kind: "denied" } : { kind: "undetermined" };
}

/**
 * The Expo push token of this phone. `ask` shows the system prompt — only after the person
 * tapped «Включить push», never on its own.
 */
export async function obtainPushToken(ask: boolean): Promise<PushToken | PushPermission> {
  if (isRunningInExpoGo()) return { kind: "unsupported", reason: EXPO_GO };
  const projectId = easProjectId();
  if (!projectId) return { kind: "unsupported", reason: NO_PROJECT };
  if (Platform.OS === "android") {
    // Android 13+ shows the permission prompt only once a channel exists.
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
      name: tr("Записи и лист ожидания"),
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted" && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted")
    return status === "denied" ? { kind: "denied" } : { kind: "undetermined" };
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return { token: data, platform: Platform.OS === "ios" ? "ios" : "android" };
}

/**
 * A tap on a push, including the one that launched the app. `ready` holds the tap until the
 * session is restored; the response is cleared so it is not replayed on the next mount.
 */
export function usePushTap(ready: boolean, onTap: (data: PushData) => void): void {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!ready || !response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    onTap((response.notification.request.content.data ?? {}) as PushData);
    void Notifications.clearLastNotificationResponseAsync();
  }, [ready, response, onTap]);
}

/** A push arrived while the app is open. */
export function usePushReceived(onReceive: () => void): void {
  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener(() => onReceive());
    return () => subscription.remove();
  }, [onReceive]);
}
