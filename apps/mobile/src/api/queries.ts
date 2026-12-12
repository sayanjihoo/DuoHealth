import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AuthResponseSchema,
  ClinicsResponseSchema,
  CONSENT_VERSION,
  HealthResponseSchema,
  MeSchema,
  OtpRequestResponseSchema,
  type AuthResponse,
  type ClinicsQuery,
  type Role,
} from "@mydoc/shared";
import { api } from "@/lib/api";
import { useSession } from "@/state/session";

/** Query keys always carry user, role and clinic — cached data of clinics never mixes. */
export const keys = {
  health: ["health"] as const,
  me: (userId: string, role: Role) => ["me", userId, role] as const,
  clinics: (userId: string, role: Role, purpose: ClinicsQuery["purpose"]) =>
    ["clinics", userId, role, purpose] as const,
};

export function useHealth() {
  return useQuery({
    queryKey: keys.health,
    queryFn: () => api("/health", { auth: false, schema: HealthResponseSchema }),
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

export function useClinics(purpose: ClinicsQuery["purpose"] = "records") {
  const me = useSession((s) => s.me);
  return useQuery({
    queryKey: keys.clinics(me?.userId ?? "-", me?.activeRole ?? "patient", purpose),
    queryFn: () => api(`/v1/clinics?purpose=${purpose}`, { schema: ClinicsResponseSchema }),
    enabled: Boolean(me),
    staleTime: (query) => (query.state.data?.unavailableCount ? 0 : 10 * 60_000),
  });
}

export const authApi = {
  patientLogin: (phone: string, password: string) =>
    api("/v1/auth/patient/login", {
      method: "POST",
      auth: false,
      body: { phone, password },
      schema: AuthResponseSchema,
    }),
  doctorLogin: (phone: string, password: string) =>
    api("/v1/auth/doctor/login", {
      method: "POST",
      auth: false,
      body: { phone, password },
      schema: AuthResponseSchema,
    }),
  requestOtp: (phone: string) =>
    api("/v1/auth/doctor/otp/request", {
      method: "POST",
      auth: false,
      body: { phone },
      schema: OtpRequestResponseSchema,
    }),
  verifyOtp: (phone: string, code: string) =>
    api("/v1/auth/doctor/otp/verify", {
      method: "POST",
      auth: false,
      body: { phone, code },
      schema: AuthResponseSchema,
    }),
  me: () => api("/v1/me", { schema: MeSchema }),
};

export function useMe() {
  const me = useSession((s) => s.me);
  return useQuery({
    queryKey: keys.me(me?.userId ?? "-", me?.activeRole ?? "patient"),
    queryFn: authApi.me,
    enabled: Boolean(me),
  });
}

/** Signs in with a ready AuthResponse and wipes any cached data of a previous user. */
export function useSignIn() {
  const queryClient = useQueryClient();
  const signIn = useSession((s) => s.signIn);
  return async (auth: AuthResponse) => {
    queryClient.clear();
    await signIn(auth);
  };
}

export function useSwitchRole() {
  const queryClient = useQueryClient();
  const signIn = useSession((s) => s.signIn);
  return useMutation({
    mutationFn: (role: Role) =>
      api("/v1/me/active-role", { method: "POST", body: { role }, schema: AuthResponseSchema }),
    onSuccess: async (auth) => {
      queryClient.clear();
      await signIn(auth);
    },
  });
}

export function useAcceptConsent() {
  const setMe = useSession((s) => s.setMe);
  return useMutation({
    mutationFn: () =>
      api("/v1/me/consent", {
        method: "POST",
        body: { version: CONSENT_VERSION },
        schema: MeSchema,
      }),
    onSuccess: (me) => setMe(me),
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const signOut = useSession((s) => s.signOut);
  return async () => {
    const token = useSession.getState().accessToken;
    if (token) {
      // Use the old token without refreshing. Local logout works while the server is unreachable.
      void api("/v1/auth/logout", {
        method: "POST",
        auth: false,
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
    queryClient.clear();
    await signOut();
  };
}
