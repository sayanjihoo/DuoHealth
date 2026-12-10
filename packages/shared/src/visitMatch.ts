import type { Appointment, VisitSummary } from "./api/patient";
import { hhmmToSeconds } from "./time";

type AppointmentRef = Pick<Appointment, "place" | "day" | "timeFrom" | "timeTo" | "doctor">;

/**
 * The visit (protocol from MyDoc `/patientseeing`) written for a past appointment (ТЗ 4.4).
 * `/patientseeing` carries no appointment id, so the link is clinic + doctor + day; with several
 * visits that day the one written closest to the end of the appointment wins. null — no protocol
 * has been published for this appointment (yet).
 */
export function visitForAppointment(
  appointment: AppointmentRef,
  visits: readonly VisitSummary[],
): VisitSummary | null {
  const end = hhmmToSeconds(appointment.timeTo);
  let best: VisitSummary | null = null;
  let bestGap = Infinity;
  for (const v of visits) {
    if (v.place.clinicId !== appointment.place.clinicId) continue;
    if (v.doctor.id !== appointment.doctor.id || v.day !== appointment.day) continue;
    const gap = Math.abs(hhmmToSeconds(v.time) - end);
    if (gap < bestGap) {
      best = v;
      bestGap = gap;
    }
  }
  return best;
}
