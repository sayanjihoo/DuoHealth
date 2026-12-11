import { createHash } from "node:crypto";
import { isMyDocError, PRIORITY, type MyDocJournalRecord } from "@mydoc/mydoc-client";
import {
  AppError,
  generateStartTimes,
  hhmmToSeconds,
  myDocDayTimeToDate,
  normalizeMyDocDay,
  normalizeMyDocTime,
  secondsSinceMyDocMidnight,
  todayInMyDoc,
  type Appointment,
  type AppointmentStatus,
  type AvailabilityResponse,
  type CreateAppointmentBody,
  type RescheduleAppointmentBody,
} from "@mydoc/shared";
import type { AuthContext } from "../auth/sessions";
import { audit, type GatewayDeps } from "../http/context";
import type { MembershipRecord } from "../storage/types";

/**
 * How close to the visit a patient may still cancel or move it in the app. MyDoc API exposes no
 * clinic rule for this, so it is our default, to be agreed with the customer (docs/security.md).
 */
export const CHANGE_CUTOFF_MINUTES = 120;
/** Earliest start offered today: the patient needs time to get there. */
const SAME_DAY_LEAD_MINUTES = 30;
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

const STATUS: Record<number, AppointmentStatus> = {
  1: "waiting",
  2: "came",
  3: "noShow",
  4: "confirmed",
  5: "prepaid",
};

export function statusOf(
  row: Pick<MyDocJournalRecord, "status" | "rec_status">,
): AppointmentStatus {
  if (Number(row.rec_status) === 0) return "cancelled";
  return STATUS[Number(row.status)] ?? "waiting";
}

interface RowTimes {
  day: string;
  timeFrom: string;
  timeTo: string;
  startsAt: Date;
  endsAt: Date;
}

export function timesOf(row: Pick<MyDocJournalRecord, "day" | "timefrom" | "timeto">): RowTimes {
  const day = normalizeMyDocDay(row.day);
  const timeFrom = normalizeMyDocTime(row.timefrom);
  const timeTo = normalizeMyDocTime(row.timeto);
  return {
    day,
    timeFrom,
    timeTo,
    startsAt: myDocDayTimeToDate(day, timeFrom),
    endsAt: myDocDayTimeToDate(day, timeTo === "24:00" ? "23:59" : timeTo),
  };
}

/** Clinic rules as we know them: only active, future visits, not later than the cutoff. */
export function changeAllowed(status: AppointmentStatus, startsAt: Date, now: Date): boolean {
  if (!["waiting", "confirmed", "prepaid"].includes(status)) return false;
  return startsAt.getTime() - now.getTime() >= CHANGE_CUTOFF_MINUTES * 60_000;
}

/** Journal row → app appointment. sal_value (salary deduction) is never exposed. */
export async function toAppointment(
  deps: GatewayDeps,
  clinicId: string,
  row: MyDocJournalRecord,
  now: Date,
): Promise<Appointment> {
  const [place, doctor, services] = await Promise.all([
    deps.directory.place(clinicId, row.branch_id),
    deps.directory.doctor(clinicId, row.master_id),
    deps.directory.serviceMap(clinicId).catch(() => new Map()),
  ]);
  const times = timesOf(row);
  const status = statusOf(row);
  const items = row.details.map((d) => ({
    id: d.service_id,
    name: services.get(d.service_id)?.name ?? `Услуга №${d.service_id}`,
    cost: Number(d.cost) || 0,
  }));
  const allowed = changeAllowed(status, times.startsAt, now);
  return {
    id: row.id,
    place,
    day: times.day,
    timeFrom: times.timeFrom,
    timeTo: times.timeTo,
    doctor,
    services: items,
    totalCost: items.reduce((sum, s) => sum + s.cost, 0),
    status,
    canCancel: allowed,
    canReschedule: allowed,
  };
}

/** The patient's appointment in this clinic, or NOT_FOUND — never someone else's. */
export async function loadOwnAppointment(
  deps: GatewayDeps,
  membership: MembershipRecord,
  id: number,
): Promise<MyDocJournalRecord> {
  if (!membership.mydocPatientId) throw new AppError("NOT_FOUND", "Запись не найдена.");
  const client = await deps.registry.client(membership.clinicId);
  const res = await client.journal(
    { id, limit: 5 },
    { maxPages: 1, priority: PRIORITY.interactive },
  );
  const row = res.items.find((r) => r.id === id && r.patient_id === membership.mydocPatientId);
  if (!row) throw new AppError("NOT_FOUND", "Запись не найдена.");
  return row;
}

/** Upcoming or past appointments in every clinic where the patient has a card, in parallel. */
export async function listAppointments(
  deps: GatewayDeps,
  memberships: MembershipRecord[],
  scope: "upcoming" | "past",
  now: Date,
): Promise<{ appointments: Appointment[]; unavailable: string[] }> {
  const unavailable: string[] = [];
  const perClinic = await Promise.all(
    memberships.map(async (m) => {
      if (!m.mydocPatientId) return [];
      try {
        const client = await deps.registry.client(m.clinicId);
        const res = await client.journal(
          { patient_id: m.mydocPatientId, limit: 100 },
          { maxPages: 5, priority: PRIORITY.normal },
        );
        const rows = res.items.filter((r) => r.patient_id === m.mydocPatientId);
        const picked = rows.filter((r) => {
          const status = statusOf(r);
          const { endsAt } = timesOf(r);
          const upcoming = status !== "cancelled" && endsAt.getTime() > now.getTime();
          return scope === "upcoming" ? upcoming : !upcoming;
        });
        return Promise.all(picked.map((r) => toAppointment(deps, m.clinicId, r, now)));
      } catch (error) {
        if (isMyDocError(error)) {
          unavailable.push(m.clinicId);
          return [];
        }
        throw error;
      }
    }),
  );
  const startOf = (a: Appointment) => `${a.day} ${a.timeFrom}`;
  const appointments = perClinic
    .flat()
    .sort((a, b) =>
      scope === "upcoming"
        ? startOf(a).localeCompare(startOf(b))
        : startOf(b).localeCompare(startOf(a)),
    );
  return { appointments, unavailable };
}

/** Free start times for the wizard: MyDoc windows → grid of starts that fit the whole visit. */
export async function availability(
  deps: GatewayDeps,
  clinicId: string,
  q: { branchId: number; serviceIds: number[]; doctorId: number; date?: string | undefined },
  now: Date,
): Promise<AvailabilityResponse> {
  const record = await deps.registry.get(clinicId);
  const today = todayInMyDoc(now);

  const startsOn = async (date: string | undefined) => {
    const res = await deps.directory.availability(
      clinicId,
      q.branchId,
      q.serviceIds,
      q.doctorId,
      date,
    );
    const day = normalizeMyDocDay(res.date);
    let durationSec = Number(res.min_duration) || 0;
    if (!durationSec) {
      const services = await deps.directory.serviceMap(clinicId);
      durationSec = q.serviceIds.reduce((sum, id) => sum + (services.get(id)?.durationSec ?? 0), 0);
    }
    if (!durationSec) durationSec = 20 * 60;
    const notBefore =
      day === today ? secondsSinceMyDocMidnight(now) + SAME_DAY_LEAD_MINUTES * 60 : 0;
    const times = generateStartTimes(
      res.slots.map((s) => ({ from: Number(s.from), to: Number(s.to) })),
      durationSec,
      { stepMinutes: record.slotStepMin, notBeforeSeconds: notBefore },
    ).map((t) => ({ time: t.time, part: t.part }));
    return {
      date: day,
      durationSec,
      times,
      availableDates: res.available_dates.map((d) => normalizeMyDocDay(d)),
    };
  };

  let result = await startsOn(q.date);
  // MyDoc may still list today while every start is already too close to "now". Today's answer
  // comes from the 30 s cache, so this check is free in the usual flow (first day → that day).
  if (result.availableDates.includes(today)) {
    const todayHasTimes =
      result.date === today ? result.times.length > 0 : (await startsOn(today)).times.length > 0;
    if (!todayHasTimes) {
      const rest = result.availableDates.filter((d) => d !== today);
      // The app asked for "the first free day" and got an empty today — move on.
      if (!q.date && result.date === today && rest[0]) result = await startsOn(rest[0]);
      result = { ...result, availableDates: result.availableDates.filter((d) => d !== today) };
    }
  }
  return {
    date: result.date,
    availableDates: result.availableDates,
    durationMin: Math.round(result.durationSec / 60),
    times: result.times,
  };
}

export function bodyHash(body: CreateAppointmentBody): string {
  const canonical = { ...body, serviceIds: [...body.serviceIds].sort((a, b) => a - b) };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex").slice(0, 32);
}

/**
 * Books a visit (POST /appointments, scenario A: the patient's existing card, cl_id).
 * - The same Idempotency-Key returns the same appointment (repeated tap, flaky network).
 * - POST is never retried blindly: on a timeout we look the visit up in /journal first (ТЗ 9.2).
 */
export async function createAppointment(
  deps: GatewayDeps,
  auth: AuthContext,
  membership: MembershipRecord,
  body: CreateAppointmentBody,
  idempotencyKey: string,
  now: Date,
): Promise<{ appointment: Appointment; replayed: boolean }> {
  const clinicId = membership.clinicId;
  const patientId = membership.mydocPatientId;
  if (!patientId) {
    throw new AppError(
      "FORBIDDEN",
      "В этой клинике нет вашей карточки. Для первой записи обратитесь в регистратуру.",
    );
  }
  const hash = bodyHash(body);
  const previous = await deps.storage.idempotency.get(auth.user.id, idempotencyKey);
  if (previous) {
    if (previous.requestHash !== hash || previous.clinicId !== clinicId) {
      throw new AppError("CONFLICT", "Этот запрос уже отправлялся с другими данными.");
    }
    const row = await loadOwnAppointment(deps, membership, previous.appointmentId);
    return { appointment: await toAppointment(deps, clinicId, row, now), replayed: true };
  }

  const start = myDocDayTimeToDate(body.day, body.time);
  if (start.getTime() <= now.getTime()) {
    throw new AppError("NO_WINDOW", "Это время уже прошло. Выберите другое.");
  }

  const record = await deps.registry.get(clinicId);
  const client = await deps.registry.client(clinicId);
  const source = await deps.registry.bookingSource(record, client);
  const serviceCsv = body.serviceIds.join(",");
  let appointmentId: number;
  try {
    const created = await client.createAppointment({
      branch_id: body.branchId,
      master_id: body.doctorId,
      service_ids: serviceCsv,
      day: body.day,
      time_from: body.time,
      country_id: record.defaultCountryId,
      source,
      cl_id: patientId,
    });
    appointmentId = created.id;
  } catch (error) {
    if (!isMyDocError(error) || (error.kind !== "timeout" && error.kind !== "network")) throw error;
    // The request may have reached MyDoc. Look before anyone repeats it.
    const found = await findBooked(deps, clinicId, patientId, body);
    if (!found) throw error;
    appointmentId = found.id;
  }

  await deps.storage.idempotency.put({
    userId: auth.user.id,
    key: idempotencyKey,
    requestHash: hash,
    clinicId,
    appointmentId,
    expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
  });
  deps.directory.invalidateDoctorSlots(clinicId, body.doctorId);
  await audit(deps, auth, "appointment.create", {
    clinicId,
    entity: "appointment",
    entityId: appointmentId,
  });

  const row = await loadOwnAppointment(deps, membership, appointmentId);
  return { appointment: await toAppointment(deps, clinicId, row, now), replayed: false };
}

/** Active visit of this patient with the same doctor, day and start — the one we tried to book. */
export async function findBooked(
  deps: GatewayDeps,
  clinicId: string,
  patientId: number,
  body: CreateAppointmentBody,
): Promise<MyDocJournalRecord | null> {
  try {
    const client = await deps.registry.client(clinicId);
    const res = await client.journal(
      { patient_id: patientId, day: body.day, limit: 50 },
      { maxPages: 1, priority: PRIORITY.interactive },
    );
    const wanted = hhmmToSeconds(body.time);
    return (
      res.items.find(
        (r) =>
          r.patient_id === patientId &&
          r.master_id === body.doctorId &&
          statusOf(r) !== "cancelled" &&
          hhmmToSeconds(timesOf(r).timeFrom) === wanted,
      ) ?? null
    );
  } catch {
    return null;
  }
}

function assertChangeable(row: MyDocJournalRecord, now: Date, action: "cancel" | "move"): void {
  const status = statusOf(row);
  if (status === "cancelled") throw new AppError("APPOINTMENT_CANCELLED");
  if (!changeAllowed(status, timesOf(row).startsAt, now)) {
    const what = action === "cancel" ? "Отменить" : "Перенести";
    throw new AppError(
      "CONFLICT",
      `${what} запись в приложении можно не позднее чем за ${CHANGE_CUTOFF_MINUTES / 60} часа до приёма. Позвоните в клинику.`,
    );
  }
}

/** PATCH /appointments/{id}: patient and branch stay; the full service list is sent again. */
export async function rescheduleAppointment(
  deps: GatewayDeps,
  auth: AuthContext,
  membership: MembershipRecord,
  id: number,
  body: RescheduleAppointmentBody,
  now: Date,
): Promise<Appointment> {
  const row = await loadOwnAppointment(deps, membership, id);
  assertChangeable(row, now, "move");
  if (myDocDayTimeToDate(body.day, body.time).getTime() <= now.getTime()) {
    throw new AppError("NO_WINDOW", "Это время уже прошло. Выберите другое.");
  }
  const client = await deps.registry.client(membership.clinicId);
  const doctorId = body.doctorId ?? row.master_id;
  await client.rescheduleAppointment(id, {
    day: body.day,
    time_from: body.time,
    master_id: doctorId,
    service_ids: row.details.map((d) => d.service_id).join(","),
  });
  deps.directory.invalidateDoctorSlots(membership.clinicId, row.master_id);
  deps.directory.invalidateDoctorSlots(membership.clinicId, doctorId);
  await audit(deps, auth, "appointment.reschedule", {
    clinicId: membership.clinicId,
    entity: "appointment",
    entityId: id,
  });
  const updated = await loadOwnAppointment(deps, membership, id);
  return toAppointment(deps, membership.clinicId, updated, now);
}

/** DELETE /appointments/{id}: soft cancel, idempotent on both sides. */
export async function cancelAppointment(
  deps: GatewayDeps,
  auth: AuthContext,
  membership: MembershipRecord,
  id: number,
  reason: string | undefined,
  now: Date,
): Promise<Appointment> {
  const row = await loadOwnAppointment(deps, membership, id);
  if (statusOf(row) === "cancelled") return toAppointment(deps, membership.clinicId, row, now);
  assertChangeable(row, now, "cancel");
  const client = await deps.registry.client(membership.clinicId);
  await client.cancelAppointment(id, {
    branch_id: row.branch_id,
    comment: `Отменено пациентом в приложении${reason ? `: ${reason}` : ""}`.slice(0, 255),
  });
  deps.directory.invalidateDoctorSlots(membership.clinicId, row.master_id);
  await audit(deps, auth, "appointment.cancel", {
    clinicId: membership.clinicId,
    entity: "appointment",
    entityId: id,
  });
  return toAppointment(deps, membership.clinicId, { ...row, rec_status: 0 }, now);
}
