import type { Appointment, VisitSummary } from "./api/patient";

type AppointmentRef = Pick<Appointment, "id" | "place" | "doctor">;

/**
 * The caller must supply protocols from the same authorized patient's cabinet as the appointment.
 * A publication date is not an encounter date. Never infer a relation from timestamps.
 */
export function visitForAppointment(
  appointment: AppointmentRef,
  visits: readonly VisitSummary[],
): VisitSummary | null {
  const { place, doctor, id } = appointment;
  const exact = visits.filter(
    (visit) =>
      visit.appointmentId === id &&
      visit.place.source === place.source &&
      visit.place.clinicId === place.clinicId &&
      visit.place.branchId === place.branchId &&
      visit.doctor.id === doctor.id,
  );
  return exact.length === 1 ? exact[0]! : null;
}
