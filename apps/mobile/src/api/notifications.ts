import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import {
  DeviceResponseSchema,
  MobileNotificationSettingsResponseSchema,
  type NotificationEvent,
  type NotificationSettingsResponse,
} from "@mydoc/shared";
import { api } from "@/lib/api";
import { obtainPushToken, pushPermission, type PushPermission } from "@/lib/push";
import { PUSH_OPT_OUT_KEY, secureStorage } from "@/lib/secureStorage";
import { useSession } from "@/state/session";

/** The gateway's id of this phone in the current session (memory only). */
export const usePushDevice = create<{ deviceId: string | null; set(id: string | null): void }>(
  (set) => ({ deviceId: null, set: (deviceId) => set({ deviceId }) }),
);

function useKey() {
  const u = useSession((s) => s.me?.userId ?? "-");
  const role = useSession((s) => s.me?.activeRole ?? "patient");
  return ["notification-settings", u, role] as const;
}

export function useNotificationSettings() {
  return useQuery({
    queryKey: useKey(),
    queryFn: () =>
      api("/v1/notification-settings", { schema: MobileNotificationSettingsResponseSchema }),
  });
}

/** One switch of the settings screen; the screen flips at once and rolls back on error. */
export function useSetPush() {
  const queryClient = useQueryClient();
  const key = useKey();
  return useMutation({
    mutationFn: (change: { event: NotificationEvent; push: boolean }) =>
      api("/v1/notification-settings", {
        method: "PUT",
        body: { settings: [change] },
        schema: MobileNotificationSettingsResponseSchema,
      }),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<NotificationSettingsResponse>(key);
      if (previous) {
        queryClient.setQueryData<NotificationSettingsResponse>(key, {
          ...previous,
          settings: previous.settings.map((s) =>
            s.event === change.event ? { ...s, push: change.push } : s,
          ),
        });
      }
      return { previous };
    },
    onError: (_error, _change, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
    },
    onSuccess: (data) => queryClient.setQueryData(key, data),
  });
}

/**
 * At sign-in and app start: re-register the phone if push was allowed before and the person did
 * not turn it off here. Never shows the system prompt.
 */
export async function registerThisPhoneQuietly(): Promise<void> {
  if ((await secureStorage.get(PUSH_OPT_OUT_KEY)) === "1") return;
  await registerThisPhone(false);
}

/** Sends this phone's Expo token to the gateway; returns why not if push cannot work here. */
export async function registerThisPhone(ask: boolean): Promise<PushPermission | null> {
  const result = await obtainPushToken(ask);
  if (!("token" in result)) return result;
  const { device } = await api("/v1/devices", {
    method: "POST",
    body: { expoPushToken: result.token, platform: result.platform },
    schema: DeviceResponseSchema,
  });
  usePushDevice.getState().set(device.id);
  return null;
}

/** Push on this phone: permission, whether the gateway knows the phone, turn on / off. */
export function usePushOnThisPhone() {
  const queryClient = useQueryClient();
  const key = useKey();
  const settings = useNotificationSettings();
  const deviceId = usePushDevice((s) => s.deviceId);
  const [permission, setPermission] = useState<PushPermission | null>(null);

  const recheck = useCallback(() => {
    void pushPermission().then(setPermission);
  }, []);
  useEffect(recheck, [recheck]);

  const enable = useMutation({
    mutationFn: async () => {
      const blocked = await registerThisPhone(true);
      if (!blocked) await secureStorage.remove(PUSH_OPT_OUT_KEY);
      return blocked;
    },
    onSettled: () => {
      recheck();
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });
  const disable = useMutation({
    mutationFn: async () => {
      await secureStorage.set(PUSH_OPT_OUT_KEY, "1");
      if (deviceId) await api(`/v1/devices/${deviceId}`, { method: "DELETE" });
      usePushDevice.getState().set(null);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  });

  return {
    settings,
    permission,
    /** The gateway sends pushes for this session to this phone */
    active: (settings.data?.devices ?? 0) > 0,
    serverEnabled: settings.data?.pushEnabled ?? true,
    enable,
    disable,
    recheck,
  };
}
