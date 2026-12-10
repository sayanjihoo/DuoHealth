import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useEffect } from "react";
import { registerThisPhoneQuietly, usePushDevice } from "@/api/notifications";
import { usePushReceived, usePushTap } from "@/lib/push";
import { useSession } from "@/state/session";

/**
 * Glue between the phone's push and the app (ТЗ 8.2): keeps the phone registered for the
 * current session, refreshes the inbox when a push arrives, and opens the inbox of the active
 * role on a tap. The push itself says nothing medical, so the tap only leads to the inbox.
 */
export function PushBridge() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const userId = useSession((s) => s.me?.userId ?? null);
  const role = useSession((s) => s.me?.activeRole ?? null);
  const ready = useSession(
    (s) => s.status === "signedIn" && s.roleChosen && Boolean(s.me?.consentAcceptedAt),
  );

  useEffect(() => {
    if (!ready || !userId) {
      usePushDevice.getState().set(null);
      return;
    }
    // A failure here only means no push on this phone; the inbox works regardless.
    void registerThisPhoneQuietly()
      .then(() => queryClient.invalidateQueries({ queryKey: ["notification-settings"] }))
      .catch(() => undefined);
  }, [ready, userId, queryClient]);

  const refreshInbox = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: ["inbox"] }),
    [queryClient],
  );
  usePushReceived(refreshInbox);

  const open = useCallback(() => {
    refreshInbox();
    router.push(role === "doctor" ? "/inbox" : "/notifications");
  }, [refreshInbox, role, router]);
  usePushTap(ready && role !== null, open);

  return null;
}
