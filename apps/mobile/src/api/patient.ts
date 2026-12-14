import { createContext, useContext } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AppointmentResponseSchema,
  AppointmentsResponseSchema,
  AvailabilityResponseSchema,
  BookingDoctorsResponseSchema,
  BonusesResponseSchema,
  BookingServicesResponseSchema,
  BranchStaffResponseSchema,
  ClinicsResponseSchema,
  FirstAppointmentResponseSchema,
  PatientFilesResponseSchema,
  PatientProfileResponseSchema,
  PaymentsResponseSchema,
  VisitResponseSchema,
  VisitsResponseSchema,
  type CreateAppointmentBody,
  type FirstAppointmentBody,
  type FirstAppointmentResponse,
  type RescheduleAppointmentBody,
} from "@mydoc/shared";
import { api } from "@/lib/api";
import { useSession } from "@/state/session";

/**
 * Patient data hooks. Every key carries the user and the clinic, so data of two clinics or two
 * accounts never mixes in the cache (ТЗ 3.3). Medical data lives in memory only.
 */
function useUserKey() {
  const scope = useContext(BookingScope);
  const userId = useSession((s) => s.me?.userId ?? "-");
  return scope === "guest" ? "guest" : userId;
}

/**
 * Who uses the booking wizard: a signed-in patient (cabinet API) or a guest from the first screen
 * (public API, no token). The catalog hooks below follow it, so the same screens serve both.
 */
export type BookingScopeKind = "patient" | "guest";
export const BookingScope = createContext<BookingScopeKind>("patient");

function useCatalog() {
  const scope = useContext(BookingScope);
  return scope === "guest"
    ? { base: "/v1/public", auth: false, scope }
    : { base: "/v1/patient", auth: true, scope };
}

export const patientKeys = {
  all: (u: string) => ["patient", u] as const,
  appointments: (u: string, scope: "upcoming" | "past") =>
    ["patient", u, "appointments", scope] as const,
  appointment: (u: string, clinicId: string, id: number) =>
    ["patient", u, "appointments", clinicId, id] as const,
  services: (u: string, clinicId: string, branchId: number) =>
    ["patient", u, "services", clinicId, branchId] as const,
  doctors: (u: string, clinicId: string, branchId: number, serviceIds: string) =>
    ["patient", u, "doctors", clinicId, branchId, serviceIds] as const,
  availability: (
    u: string,
    clinicId: string,
    branchId: number,
    serviceIds: string,
    doctorId: number,
    date: string | null,
  ) => ["patient", u, "slots", clinicId, branchId, serviceIds, doctorId, date ?? "first"] as const,
  visits: (u: string, clinicId: string) => ["patient", u, "visits", clinicId] as const,
  visit: (u: string, clinicId: string, id: number) =>
    ["patient", u, "visit", clinicId, id] as const,
  payments: (u: string, clinicId: string) => ["patient", u, "payments", clinicId] as const,
};

export function useAppointments(scope: "upcoming" | "past", options: { enabled?: boolean } = {}) {
  const u = useUserKey();
  return useQuery({
    queryKey: patientKeys.appointments(u, scope),
    queryFn: () =>
      api(`/v1/patient/appointments?scope=${scope}&view=timeline`, {
        schema: AppointmentsResponseSchema,
      }),
    enabled: options.enabled ?? true,
  });
}

export function useAppointment(clinicId: string, id: number) {
  const u = useUserKey();
  return useQuery({
    queryKey: patientKeys.appointment(u, clinicId, id),
    queryFn: () =>
      api(`/v1/patient/clinics/${clinicId}/appointments/${id}`, {
        schema: AppointmentResponseSchema,
      }),
  });
}

export function useConfirmAttendance(clinicId: string, id: number) {
  const u = useUserKey();
  const queryClient = useQueryClient();
  const queryKey = patientKeys.appointment(u, clinicId, id);
  return useMutation({
    mutationFn: (revision: string) =>
      api(`/v1/patient/clinics/${clinicId}/appointments/${id}/attendance`, {
        method: "PUT",
        body: { revision },
        schema: AppointmentResponseSchema,
      }),
    onSuccess: (result) => queryClient.setQueryData(queryKey, result),
    onError: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  });
}

export function useBookingServices(clinicId: string | null, branchId: number | null) {
  const u = useUserKey();
  const { base, auth } = useCatalog();
  return useQuery({
    queryKey: patientKeys.services(u, clinicId ?? "-", branchId ?? 0),
    queryFn: () =>
      api(`${base}/clinics/${clinicId}/services?branchId=${branchId}`, {
        auth,
        schema: BookingServicesResponseSchema,
      }),
    enabled: Boolean(clinicId && branchId),
    staleTime: 5 * 60_000,
  });
}

export function useBookingDoctors(
  clinicId: string | null,
  branchId: number | null,
  serviceIds: number[],
) {
  const u = useUserKey();
  const { base, auth } = useCatalog();
  const csv = serviceIds.join(",");
  return useQuery({
    queryKey: patientKeys.doctors(u, clinicId ?? "-", branchId ?? 0, csv),
    queryFn: () =>
      api(`${base}/clinics/${clinicId}/doctors?branchId=${branchId}&serviceIds=${csv}`, {
        auth,
        schema: BookingDoctorsResponseSchema,
      }),
    enabled: Boolean(clinicId && branchId && csv),
    staleTime: 5 * 60_000,
  });
}

export function loadAvailability(
  base: string,
  auth: boolean,
  params: {
    clinicId: string | null;
    branchId: number | null;
    serviceIds: number[];
    doctorId: number | null;
    date: string | null;
  },
) {
  const { clinicId, branchId, doctorId, date } = params;
  const csv = params.serviceIds.join(",");
  return api(
    `${base}/clinics/${clinicId}/availability?branchId=${branchId}&serviceIds=${csv}&doctorId=${doctorId}${date ? `&date=${date}` : ""}`,
    { auth, schema: AvailabilityResponseSchema },
  );
}

export function useAvailability(params: {
  clinicId: string | null;
  branchId: number | null;
  serviceIds: number[];
  doctorId: number | null;
  date: string | null;
}) {
  const u = useUserKey();
  const { base, auth } = useCatalog();
  const { clinicId, branchId, doctorId, date } = params;
  const csv = params.serviceIds.join(",");
  return useQuery({
    queryKey: patientKeys.availability(u, clinicId ?? "-", branchId ?? 0, csv, doctorId ?? 0, date),
    queryFn: () => loadAvailability(base, auth, params),
    enabled: Boolean(clinicId && branchId && csv && doctorId),
    // Free time changes fast: always ask again when the screen comes back.
    staleTime: 15_000,
  });
}

/** A fresh key per confirm screen: a repeated tap or a retry never books twice. */
export function newIdempotencyKey(): string {
  return `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** After any change of a booking: lists and free time of this clinic are stale. */
function useInvalidateBookings() {
  const queryClient = useQueryClient();
  const u = useUserKey();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["patient", u, "appointments"] }),
      queryClient.invalidateQueries({ queryKey: ["patient", u, "slots"] }),
      queryClient.invalidateQueries({ queryKey: ["patient", u, "services"] }),
    ]);
  };
}

export function useCreateAppointment(clinicId: string, idempotencyKey: string) {
  const invalidate = useInvalidateBookings();
  return useMutation({
    mutationFn: (body: CreateAppointmentBody) =>
      api(`/v1/patient/clinics/${clinicId}/appointments`, {
        method: "POST",
        body,
        headers: { "Idempotency-Key": idempotencyKey },
        schema: AppointmentResponseSchema,
      }),
    onSettled: invalidate,
  });
}

/**
 * First visit to a clinic without the patient's card (scenario B). A signed-in patient gets the
 * card linked (linked = true) and the clinic appears in the cabinet; a guest gets the visit only.
 */
export function useFirstAppointment(clinicId: string, idempotencyKey: string) {
  const { base, auth, scope } = useCatalog();
  const invalidate = useInvalidateBookings();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: FirstAppointmentBody): Promise<FirstAppointmentResponse> => {
      const url = `${base}/clinics/${clinicId}/first-appointment`;
      const headers = { "Idempotency-Key": idempotencyKey };
      if (scope === "guest") {
        const res = await api(url, {
          method: "POST",
          auth,
          body,
          headers,
          schema: AppointmentResponseSchema,
        });
        return { appointment: res.appointment, linked: false };
      }
      return api(url, { method: "POST", body, headers, schema: FirstAppointmentResponseSchema });
    },
    onSettled: invalidate,
    onSuccess: async (res) => {
      // The new card: the clinic joins «Мои записи», the medical record and the ribbon.
      if (res.linked) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["clinics"] }),
          queryClient.invalidateQueries({ queryKey: ["me"] }),
        ]);
      }
    },
  });
}

/**
 * Specialties and doctors of a branch. Public catalog data, the same for a guest and a patient,
 * so it always uses the public route. The answer carries when the gateway read MyDoc.
 */
export function useBranchSpecialists(clinicId: string | null, branchId: number | null) {
  return useQuery({
    queryKey: ["public", "specialists", clinicId ?? "-", branchId ?? 0],
    queryFn: () =>
      api(`/v1/public/clinics/${clinicId}/specialists?branchId=${branchId}`, {
        auth: false,
        schema: BranchStaffResponseSchema,
      }),
    enabled: Boolean(clinicId && branchId),
    staleTime: 60_000,
  });
}

/** Clinics with online booking, for the guest wizard (no account). */
export function usePublicClinics() {
  return useQuery({
    queryKey: ["public", "clinics"],
    queryFn: () => api("/v1/public/clinics", { auth: false, schema: ClinicsResponseSchema }),
    staleTime: (query) => (query.state.data?.unavailableCount ? 0 : 10 * 60_000),
  });
}

export function useRescheduleAppointment(clinicId: string, id: number) {
  const invalidate = useInvalidateBookings();
  return useMutation({
    mutationFn: (body: RescheduleAppointmentBody) =>
      api(`/v1/patient/clinics/${clinicId}/appointments/${id}`, {
        method: "PATCH",
        body,
        schema: AppointmentResponseSchema,
      }),
    onSettled: invalidate,
  });
}

export function useCancelAppointment(clinicId: string, id: number) {
  const invalidate = useInvalidateBookings();
  return useMutation({
    mutationFn: (reason?: string) =>
      api(
        `/v1/patient/clinics/${clinicId}/appointments/${id}${reason ? `?reason=${encodeURIComponent(reason)}` : ""}`,
        { method: "DELETE", schema: AppointmentResponseSchema },
      ),
    onSettled: invalidate,
  });
}

export function useVisits(clinicId: string | null) {
  const u = useUserKey();
  return useQuery({
    queryKey: patientKeys.visits(u, clinicId ?? "-"),
    queryFn: () => api(`/v1/patient/clinics/${clinicId}/visits`, { schema: VisitsResponseSchema }),
    enabled: Boolean(clinicId),
  });
}

export function useVisit(clinicId: string, id: number) {
  const u = useUserKey();
  return useQuery({
    queryKey: patientKeys.visit(u, clinicId, id),
    queryFn: () =>
      api(`/v1/patient/clinics/${clinicId}/visits/${id}`, { schema: VisitResponseSchema }),
    enabled: Boolean(clinicId && id),
  });
}

export function usePayments(clinicId: string | null) {
  const u = useUserKey();
  return useQuery({
    queryKey: patientKeys.payments(u, clinicId ?? "-"),
    queryFn: () =>
      api(`/v1/patient/clinics/${clinicId}/payments`, { schema: PaymentsResponseSchema }),
    enabled: Boolean(clinicId),
  });
}

export function useFiles(clinicId: string | null) {
  const u = useUserKey();
  return useQuery({
    queryKey: ["patient", u, "files", clinicId ?? "-"],
    queryFn: () =>
      api(`/v1/patient/clinics/${clinicId}/files`, { schema: PatientFilesResponseSchema }),
    enabled: Boolean(clinicId),
  });
}

export function useBonuses(clinicId: string | null) {
  const u = useUserKey();
  return useQuery({
    queryKey: ["patient", u, "bonuses", clinicId ?? "-"],
    queryFn: () =>
      api(`/v1/patient/clinics/${clinicId}/bonuses`, { schema: BonusesResponseSchema }),
    enabled: Boolean(clinicId),
  });
}

export function useProfile() {
  const u = useUserKey();
  return useQuery({
    queryKey: ["patient", u, "profile"],
    queryFn: () => api("/v1/patient/profile", { schema: PatientProfileResponseSchema }),
  });
}
