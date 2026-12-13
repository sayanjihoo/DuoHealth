import { createHash } from "node:crypto";
import {
  isMyDocError,
  MyDocError,
  PRIORITY,
  type BookingAvailabilityResult,
  type MyDocJournalRecord,
} from "@mydoc/mydoc-client";
import {
  AppError,
  generateStartTimes,
  hhmmToSeconds,
  isMyDocDate,
  myDocDayTimeToDate,
  normalizeMyDocDay,
  normalizeMyDocTime,
  parseMyDocDateTime,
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
import { runBookingAttempt, uncertainMyDocWrite, unknownBookingStatus } from "./bookingAttempt";

/**
 * How close to the visit a patient may still cancel or move it in the app. MyDoc API exposes no
 * clinic rule for this, so it is our default, to be agreed with the customer (docs/security.md).
 */
export const CHANGE_CUTOFF_MINUTES = 120;
/** Earliest start offered today: the patient needs time to get there. */
const SAME_DAY_LEAD_MINUTES = 30;

function liveStarts(
  windows: BookingAvailabilityResult,
  durationSec: number,
  stepMinutes: number,
  notBeforeSeconds: number,
) {
  return generateStartTimes(
    windows.slots.filter(
      ({ from, to }) => Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to <= 86_400,
    ),
    durationSec,
    { stepMinutes, notBeforeSeconds },
  ).filter(({ seconds }) => seconds % 60 === 0);
}

function sameServices(a: number[], b: number[]): boolean {
  return a.length === b.length && new Set(a).size === a.length && a.every((id) => b.includes(id));
}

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
  view?: "summary" | "timeline",
): Promise<Appointment> {
  const [place, doctor, services] = await Promise.all([
    deps.directory.place(clinicId, row.branch_id),
    view
      ? deps.directory.doctorSummary(clinicId, row.master_id)
      : deps.directory.doctor(clinicId, row.master_id),
    view === "timeline"
      ? (deps.directory.cachedServiceMap(clinicId) ?? new Map())
      : (view === "summary"
          ? deps.directory.summaryServiceMap(clinicId)
          : deps.directory.serviceMap(clinicId)
        ).catch(() => new Map()),
  ]);
  const times = timesOf(row);
  const status = statusOf(row);
  const items = row.details.map((d) => ({
    id: d.service_id,
    name: services.get(d.service_id)?.name ?? `Услуга №${d.service_id}`,
    cost: Number(d.cost) || 0,
  }));
  const allowed = changeAllowed(status, times.startsAt, now);
  const deferred =
    view === "timeline" && row.details.some((detail) => !services.has(detail.service_id));
  return {
    id: row.id,
    place,
    day: times.day,
    timeFrom: times.timeFrom,
    timeTo: times.timeTo,
    doctor,
    services: items,
    ...(deferred ? { serviceNamesDeferred: true as const } : {}),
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

/** Attendance acknowledges the current snapshot of an upcoming visit in DuoHealth. */
export async function appointmentForPatient(
  deps: GatewayDeps,
  membership: MembershipRecord,
  appointmentId: number,
  now: Date,
  confirmRevision?: string,
): Promise<Appointment> {
  const row = await loadOwnAppointment(deps, membership, appointmentId);
  const active =
    ["waiting", "confirmed", "prepaid"].includes(statusOf(row)) && timesOf(row).startsAt > now;
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        row.branch_id,
        row.master_id,
        row.day,
        row.timefrom,
        row.timeto,
        row.last_update_time,
      ]),
    )
    .digest("hex");
  if (confirmRevision !== undefined && (!active || revision !== confirmRevision)) {
    throw new AppError("CONFLICT", "Запись изменилась. Откройте её заново.");
  }
  if (confirmRevision !== undefined) {
    await deps.storage.attendance.confirm(membership.userId, membership.clinicId, row.id, revision);
  }
  const appointment = await toAppointment(deps, membership.clinicId, row, now);
  if (!active) return appointment;
  const confirmed = await deps.storage.attendance.get(
    membership.userId,
    membership.clinicId,
    row.id,
  );
  return { ...appointment, attendance: { revision, confirmed: confirmed === revision } };
}

/** Upcoming or past appointments in every clinic where the patient has a card, in parallel. */
export async function listAppointments(
  deps: GatewayDeps,
  memberships: MembershipRecord[],
  scope: "upcoming" | "past",
  now: Date,
  view?: "summary" | "timeline",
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
        return await Promise.all(picked.map((r) => toAppointment(deps, m.clinicId, r, now, view)));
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
    const day = res.date === null ? (date ?? today) : normalizeMyDocDay(res.date);
    let durationSec = Number(res.min_duration) || 0;
    const notBefore =
      day === today ? secondsSinceMyDocMidnight(now) + SAME_DAY_LEAD_MINUTES * 60 : 0;
    if (record.source === "mydoc") {
      const times =
        res.date !== null &&
        day >= today &&
        (!date || day === date) &&
        res.master_id === q.doctorId &&
        sameServices(res.service_ids, q.serviceIds) &&
        Number.isSafeInteger(durationSec) &&
        durationSec > 0
          ? liveStarts(res, durationSec, record.slotStepMin, notBefore)
          : [];
      return {
        date: date ?? day,
        durationSec: times.length ? durationSec : 0,
        times: times.map(({ time, part }) => ({ time, part })),
        availableDates: res.available_dates.filter((d) => isMyDocDate(d) && d >= today),
      };
    }
    if (!durationSec) {
      const services = await deps.directory.serviceMap(clinicId);
      durationSec = q.serviceIds.reduce((sum, id) => sum + (services.get(id)?.durationSec ?? 0), 0);
    }
    if (!durationSec) durationSec = 20 * 60;
    const times =
      day < today || (date !== undefined && day !== date)
        ? []
        : generateStartTimes(
            res.slots.map((s) => ({ from: Number(s.from), to: Number(s.to) })),
            durationSec,
            { stepMinutes: record.slotStepMin, notBeforeSeconds: notBefore },
          ).map((t) => ({ time: t.time, part: t.part }));
    return {
      date: date ?? day,
      durationSec,
      times,
      availableDates: res.available_dates
        .map((d) => normalizeMyDocDay(d))
        .filter((d) => d >= today),
    };
  };

  let result = await startsOn(q.date);
  if (!q.date && result.date < today && result.availableDates[0]) {
    result = await startsOn(result.availableDates[0]);
  }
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

/** Check the official catalog and re-read the exact window before dispatching the write. */
async function assertFreshLiveSlot(
  deps: GatewayDeps,
  clinicId: string,
  body: CreateAppointmentBody,
  stepMinutes: number,
): Promise<void> {
  const client = await deps.registry.client(clinicId);
  const branches = await deps.registry.branches(clinicId);
  if (!branches.some(({ id }) => id === body.branchId)) throw new AppError("NO_WINDOW");
  if (new Set(body.serviceIds).size !== body.serviceIds.length) throw new AppError("VALIDATION");
  const services = await Promise.all(
    body.serviceIds.map((id) =>
      client.services({ id, branch_id: body.branchId, status: 1, limit: 2 }, PRIORITY.interactive),
    ),
  );
  let catalogDuration = 0;
  for (const [index, { items, truncated }] of services.entries()) {
    const [service] = items;
    if (
      truncated ||
      items.length !== 1 ||
      !service ||
      service.id !== body.serviceIds[index] ||
      service.branch_id !== body.branchId ||
      Number(service.status) !== 1 ||
      !Number.isSafeInteger(service.duration) ||
      service.duration <= 0
    )
      throw new AppError("NO_WINDOW", "Не удалось подтвердить длительность услуги в филиале.");
    catalogDuration += service.duration;
  }
  const current = await client.bookingAvailability({
    branch_id: body.branchId,
    service_ids: body.serviceIds.join(","),
    staff_id: body.doctorId,
    datetime: body.day,
  });
  const duration = current.min_duration;
  const now = new Date(deps.now());
  const today = todayInMyDoc(now);
  const notBefore =
    body.day === today ? secondsSinceMyDocMidnight(now) + SAME_DAY_LEAD_MINUTES * 60 : 0;
  if (
    current.date !== body.day ||
    body.day < today ||
    current.master_id !== body.doctorId ||
    !sameServices(current.service_ids, body.serviceIds) ||
    duration === null ||
    !Number.isSafeInteger(duration) ||
    duration <= 0 ||
    !liveStarts(current, Math.max(duration, catalogDuration), stepMinutes, notBefore).some(
      ({ time }) => time === body.time,
    )
  )
    throw new AppError("NO_WINDOW");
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
  acceptUntil?: Date,
): Promise<{ appointment: Appointment; replayed: boolean }> {
  const clinicId = membership.clinicId;
  const patientId = membership.mydocPatientId;
  if (!patientId) {
    throw new AppError(
      "FORBIDDEN",
      "В этой клинике нет вашей карточки. Для первой записи обратитесь в регистратуру.",
    );
  }
  const result = await runBookingAttempt(
    deps.storage.idempotency,
    {
      userId: auth.user.id,
      key: idempotencyKey,
      requestHash: bodyHash(body),
      clinicId,
      operation: "existing",
      patientId,
    },
    async () => {
      if (myDocDayTimeToDate(body.day, body.time).getTime() <= now.getTime()) {
        throw new AppError("NO_WINDOW", "Это время уже прошло. Выберите другое.");
      }
      const record = await deps.registry.get(clinicId);
      const client = await deps.registry.client(clinicId);
      const source = await deps.registry.bookingSource(record, client);
      if (record.source === "mydoc") {
        await assertFreshLiveSlot(deps, clinicId, body, record.slotStepMin).catch(
          (error: unknown) => {
            deps.directory.invalidateDoctorSlots(clinicId, body.doctorId);
            throw error;
          },
        );
      }
      if (acceptUntil && deps.now() >= acceptUntil.getTime()) {
        throw new AppError(
          "CONFLICT",
          "Срок предложения истёк. Мы продолжим искать для вас время.",
        );
      }
      return async () => {
        const created = await client.createAppointment({
          branch_id: body.branchId,
          master_id: body.doctorId,
          service_ids: body.serviceIds.join(","),
          day: body.day,
          time_from: body.time,
          country_id: record.defaultCountryId,
          source,
          cl_id: patientId,
        });
        if (!validAppointmentId(created?.id) || created.patient_id !== patientId) {
          throw new MyDocError({ kind: "bad_response", method: "POST", path: "/appointments" });
        }
        return { appointmentId: created.id, patientId };
      };
    },
    async (startedAt) => {
      const row = await findBooked(deps, clinicId, patientId, body, startedAt);
      return row ? { appointmentId: row.id, patientId } : null;
    },
    () => deps.directory.invalidateDoctorSlots(clinicId, body.doctorId),
  );
  if (result.committed) {
    await audit(deps, auth, "appointment.create", {
      clinicId,
      entity: "appointment",
      entityId: result.appointmentId,
    });
  }

  const row = await loadOwnAppointment(deps, membership, result.appointmentId).catch(
    (error: unknown) => {
      throw unknownBookingStatus(error);
    },
  );
  return { appointment: await toAppointment(deps, clinicId, row, now), replayed: result.replayed };
}

export function validAppointmentId(value: number | undefined): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function createdInAttempt(value: MyDocJournalRecord["dateadd"], startedAt: Date): boolean {
  const ms = /^\d+$/u.test(String(value))
    ? Number(value) * 1000
    : parseMyDocDateTime(String(value)).getTime();
  return ms >= Math.floor(startedAt.getTime() / 1000) * 1000;
}

/** Recover only a unique matching visit added during this attempt. Missing data is inconclusive. */
export async function findBooked(
  deps: GatewayDeps,
  clinicId: string,
  patientId: number,
  body: CreateAppointmentBody,
  startedAt: Date,
): Promise<MyDocJournalRecord | null> {
  try {
    const client = await deps.registry.client(clinicId);
    const res = await client.journal(
      {
        patient_id: patientId,
        branch_id: body.branchId,
        master_id: body.doctorId,
        day: body.day,
        limit: 50,
      },
      { maxPages: 1, priority: PRIORITY.interactive },
    );
    const wanted = hhmmToSeconds(body.time);
    if (res.truncated) return null;
    const services = [...body.serviceIds].sort((a, b) => a - b).join(",");
    const matching = res.items.filter(
      (row) =>
        row.patient_id === patientId &&
        row.branch_id === body.branchId &&
        row.master_id === body.doctorId &&
        validAppointmentId(row.id) &&
        ["waiting", "confirmed", "prepaid"].includes(statusOf(row)) &&
        normalizeMyDocDay(row.day) === body.day &&
        hhmmToSeconds(normalizeMyDocTime(row.timefrom)) === wanted &&
        row.details
          .map((detail) => detail.service_id)
          .sort((a, b) => a - b)
          .join(",") === services &&
        createdInAttempt(row.dateadd, startedAt),
    );
    return matching.length === 1 ? matching[0]! : null;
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
  const doctorId = body.doctorId ?? row.master_id;
  const isTarget = (candidate: MyDocJournalRecord) =>
    statusOf(candidate) !== "cancelled" &&
    candidate.master_id === doctorId &&
    timesOf(candidate).day === body.day &&
    timesOf(candidate).timeFrom === body.time;
  if (isTarget(row)) return toAppointment(deps, membership.clinicId, row, now);
  assertChangeable(row, now, "move");
  if (myDocDayTimeToDate(body.day, body.time).getTime() <= now.getTime()) {
    throw new AppError("NO_WINDOW", "Это время уже прошло. Выберите другое.");
  }
  const client = await deps.registry.client(membership.clinicId);
  let confirmed: MyDocJournalRecord | undefined;
  try {
    await client.rescheduleAppointment(id, {
      day: body.day,
      time_from: body.time,
      master_id: doctorId,
      service_ids: row.details.map((d) => d.service_id).join(","),
    });
  } catch (error) {
    deps.directory.invalidateDoctorSlots(membership.clinicId, doctorId);
    if (!uncertainMyDocWrite(error)) throw error;
    confirmed = await loadOwnAppointment(deps, membership, id).catch(() => undefined);
    if (!confirmed || !isTarget(confirmed)) throw unknownBookingStatus(error);
  }
  deps.directory.invalidateDoctorSlots(membership.clinicId, row.master_id);
  deps.directory.invalidateDoctorSlots(membership.clinicId, doctorId);
  await audit(deps, auth, "appointment.reschedule", {
    clinicId: membership.clinicId,
    entity: "appointment",
    entityId: id,
  });
  const updated = confirmed ?? (await loadOwnAppointment(deps, membership, id));
  if (isTarget(updated)) {
    const previous = timesOf(row);
    // The gateway observed this exact old slot released. Only offers produced by this scan inherit the timestamp.
    void deps.waitlist
      .onSlotFreed(membership.clinicId, row.master_id, previous.day, {
        branchId: row.branch_id,
        day: previous.day,
        time: previous.timeFrom,
        at: new Date(deps.now()),
      })
      .catch(() => undefined); // The regular change feed and sweep retry unavailable scans.
  }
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
