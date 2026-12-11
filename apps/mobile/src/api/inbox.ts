import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AppointmentResponseSchema,
  MobileInboxResponseSchema,
  WaitlistResponseSchema,
  WaitlistSubscriptionResponseSchema,
  type WaitlistCreateBody,
} from "@mydoc/shared";
import { api } from "@/lib/api";
import { useSession } from "@/state/session";

function useKeys() {
  const u = useSession((s) => s.me?.userId ?? "-");
  const role = useSession((s) => s.me?.activeRole ?? "patient");
  return { u, role };
}

/** Inbox of the active role; polled every 30 s while the app is open. */
export function useInbox() {
  const { u, role } = useKeys();
  return useQuery({
    queryKey: ["inbox", u, role],
    queryFn: () => api("/v1/inbox", { schema: MobileInboxResponseSchema }),
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
}

export function useMarkInboxRead() {
  const queryClient = useQueryClient();
  const { u, role } = useKeys();
  return useMutation({
    mutationFn: (ids: string[] | "all") => api("/v1/inbox/read", { method: "POST", body: { ids } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["inbox", u, role] }),
  });
}

export function useWaitlist() {
  const { u } = useKeys();
  return useQuery({
    queryKey: ["patient", u, "waitlist"],
    queryFn: () => api("/v1/patient/waitlist", { schema: WaitlistResponseSchema }),
  });
}

export function useJoinWaitlist() {
  const queryClient = useQueryClient();
  const { u } = useKeys();
  return useMutation({
    mutationFn: (body: WaitlistCreateBody) =>
      api("/v1/patient/waitlist", {
        method: "POST",
        body,
        schema: WaitlistSubscriptionResponseSchema,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["patient", u, "waitlist"] });
      // the first check runs right away on the server — an offer may arrive in seconds
      setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["inbox", u] }), 3000);
    },
  });
}

export function useLeaveWaitlist() {
  const queryClient = useQueryClient();
  const { u } = useKeys();
  return useMutation({
    mutationFn: (id: string) => api(`/v1/patient/waitlist/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["patient", u, "waitlist"] }),
  });
}

export function useAcceptOffer() {
  const queryClient = useQueryClient();
  const { u } = useKeys();
  return useMutation({
    mutationFn: (offerId: string) =>
      api(`/v1/patient/waitlist/offers/${offerId}/accept`, {
        method: "POST",
        schema: AppointmentResponseSchema,
      }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["patient", u] });
      void queryClient.invalidateQueries({ queryKey: ["inbox", u] });
    },
  });
}
