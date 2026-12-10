import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DoctorAppointmentResponseSchema,
  PatientHistoryResponseSchema,
  ProtocolResponseSchema,
  ScheduleResponseSchema,
  TemplateResponseSchema,
  TemplatesResponseSchema,
  type SaveProtocolBody,
} from "@mydoc/shared";
import { api } from "@/lib/api";
import { useSession } from "@/state/session";

/** Doctor data hooks. Keys carry user and clinic; medical data stays in memory only. */
function useUserKey() {
  return useSession((s) => s.me?.userId ?? "-");
}

export function useSchedule(clinicId: string | null, date: string, branchId: number | null) {
  const u = useUserKey();
  return useQuery({
    queryKey: ["doctor", u, "schedule", clinicId ?? "-", date, branchId ?? "all"],
    queryFn: () =>
      api(
        `/v1/doctor/clinics/${clinicId}/schedule?date=${date}${branchId ? `&branchId=${branchId}` : ""}`,
        { schema: ScheduleResponseSchema },
      ),
    enabled: Boolean(clinicId),
    // New bookings from patients must show up quickly (ТЗ 9.2: desktop/app changes visible).
    staleTime: 10_000,
    refetchInterval: 60_000,
  });
}

export function useDoctorAppointment(clinicId: string, id: number) {
  const u = useUserKey();
  return useQuery({
    queryKey: ["doctor", u, "appointment", clinicId, id],
    queryFn: () =>
      api(`/v1/doctor/clinics/${clinicId}/appointments/${id}`, {
        schema: DoctorAppointmentResponseSchema,
      }),
  });
}

export function useSetVisitStatus(clinicId: string, id: number) {
  const queryClient = useQueryClient();
  const u = useUserKey();
  return useMutation({
    mutationFn: (status: "came" | "noShow" | "waiting") =>
      api(`/v1/doctor/clinics/${clinicId}/appointments/${id}/status`, {
        method: "PUT",
        body: { status },
        schema: DoctorAppointmentResponseSchema,
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(["doctor", u, "appointment", clinicId, id], data);
      void queryClient.invalidateQueries({ queryKey: ["doctor", u, "schedule", clinicId] });
    },
  });
}

export function usePatientHistory(clinicId: string, patientId: number) {
  const u = useUserKey();
  return useQuery({
    queryKey: ["doctor", u, "patient", clinicId, patientId],
    queryFn: () =>
      api(`/v1/doctor/clinics/${clinicId}/patients/${patientId}/history`, {
        schema: PatientHistoryResponseSchema,
      }),
  });
}

export function useTemplates(clinicId: string) {
  const u = useUserKey();
  return useQuery({
    queryKey: ["doctor", u, "templates", clinicId],
    queryFn: () =>
      api(`/v1/doctor/clinics/${clinicId}/protocol-templates`, { schema: TemplatesResponseSchema }),
    staleTime: 10 * 60_000,
  });
}

export function useTemplate(clinicId: string, id: number | null) {
  const u = useUserKey();
  return useQuery({
    queryKey: ["doctor", u, "template", clinicId, id ?? 0],
    queryFn: () =>
      api(`/v1/doctor/clinics/${clinicId}/protocol-templates/${id}`, {
        schema: TemplateResponseSchema,
      }),
    enabled: Boolean(id),
    staleTime: 10 * 60_000,
  });
}

export function useProtocol(clinicId: string, appointmentId: number) {
  const u = useUserKey();
  return useQuery({
    queryKey: ["doctor", u, "protocol", clinicId, appointmentId],
    queryFn: () =>
      api(`/v1/doctor/clinics/${clinicId}/appointments/${appointmentId}/protocol`, {
        schema: ProtocolResponseSchema,
      }),
  });
}

export function useSaveProtocol(clinicId: string, appointmentId: number) {
  const queryClient = useQueryClient();
  const u = useUserKey();
  return useMutation({
    mutationFn: (body: SaveProtocolBody) =>
      api(`/v1/doctor/clinics/${clinicId}/appointments/${appointmentId}/protocol`, {
        method: "PUT",
        body,
        schema: ProtocolResponseSchema,
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(["doctor", u, "protocol", clinicId, appointmentId], data);
      void queryClient.invalidateQueries({ queryKey: ["doctor", u, "patient", clinicId] });
    },
  });
}
