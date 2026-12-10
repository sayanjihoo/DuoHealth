import type { PushData, PushPermission, PushToken } from "./push";

/**
 * Web build: browsers get no push (AGENTS.md §9.5) — the inbox still works. Metro picks this file
 * for the web bundle, so expo-notifications is not shipped there.
 */
const WEB: PushPermission = {
  kind: "unsupported",
  reason: "В браузере push не приходят — установите приложение на телефон. Входящие работают.",
};

export type { PushData, PushPermission, PushToken };

export function configurePush(): void {}

export async function pushPermission(): Promise<PushPermission> {
  return WEB;
}

export async function obtainPushToken(_ask: boolean): Promise<PushToken | PushPermission> {
  return WEB;
}

export function usePushTap(_ready: boolean, _onTap: (data: PushData) => void): void {}

export function usePushReceived(_onReceive: () => void): void {}
