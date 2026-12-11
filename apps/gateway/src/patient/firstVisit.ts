import { isMyDocError, PRIORITY, type MyDocJournalRecord } from "@mydoc/mydoc-client";
import {
  AppError,
  CONSENT_VERSION,
  isoDateToMyDocDob,
  myDocDayTimeToDate,
  normalizePhone,
  type Appointment,
  type FirstAppointmentBody,
} from "@mydoc/shared";
import type { AuthContext } from "../auth/sessions";
import { audit, type GatewayDeps } from "../http/context";
import { bodyHash, findBooked, IDEMPOTENCY_TTL_MS, toAppointment } from "./appointments";

/** Who books: a signed-in patient, or a guest from the first screen (no account). */
export type FirstVisitBooker = { kind: "patient"; auth: AuthContext } | { kind: "guest" };

/** Idempotency keys of guests live in their own namespace: they are not tied to an account. */
const GUEST_USER = "guest";

/** "иванова анна-мария" → "Иванова Анна-Мария" (MyDoc expects Title Case in cl_name). */
export function titleCaseName(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .map((word) =>
      word
        .split("-")
        .map(
          (part) => part.charAt(0).toLocaleUpperCase("ru") + part.slice(1).toLocaleLowerCase("ru"),
        )
        .join("-"),
    )
    .join(" ");
}

/**
 * First visit to a clinic where the patient has no card yet (ТЗ 2.4, scenario B of
 * POST /appointments): MyDoc finds the card by IIN or creates one, and books the visit.
 *
 * Safety rules:
 * - cl_need_update = 0, always: the app never overwrites a card the clinic already has. Otherwise
 *   anyone who knows someone's IIN could change that person's phone in the clinic.
 * - A patient can link a card only in a clinic served by their identity provider, and only if
 *   MyDoc has just created it or the card's phone matches the account phone.
 * - A guest gets the visit only; nothing tells them whether the IIN already had a card.
 */
export async function bookFirstVisit(
  deps: GatewayDeps,
  booker: FirstVisitBooker,
  clinicId: string,
  body: FirstAppointmentBody,
  idempotencyKey: string,
  now: Date,
): Promise<{ appointment: Appointment; linked: boolean; replayed: boolean }> {
  const auth = booker.kind === "patient" ? booker.auth : null;
  const account = auth && (await deps.registry.allowsAccountAccess(clinicId)) ? auth : null;
  const userKey = auth ? auth.user.id : GUEST_USER;

  const hash = bodyHash(body);
  const previous = await deps.storage.idempotency.get(userKey, idempotencyKey);
  if (previous) {
    if (previous.requestHash !== hash || previous.clinicId !== clinicId || !previous.patientId) {
      throw new AppError("CONFLICT", "Этот запрос уже отправлялся с другими данными.");
    }
    const row = await loadVisit(deps, clinicId, previous.patientId, previous.appointmentId);
    return {
      appointment: await toAppointment(deps, clinicId, row, now),
      linked: Boolean(account && previous.linked),
      replayed: true,
    };
  }

  if (account) {
    const mine = await deps.storage.memberships.listByUser(account.user.id, "patient");
    if (mine.some((m) => m.clinicId === clinicId && m.mydocPatientId)) {
      throw new AppError(
        "CONFLICT",
        "В этой клинике уже есть ваша карточка — запишитесь обычным способом.",
      );
    }
  }

  if (myDocDayTimeToDate(body.day, body.time).getTime() <= now.getTime()) {
    throw new AppError("NO_WINDOW", "Это время уже прошло. Выберите другое.");
  }
  const p = body.patient;
  const phone = p.phone ? normalizePhone(p.phone) : (account?.user.phone ?? null);
  if (!phone) throw new AppError("VALIDATION", "Укажите номер телефона полностью, с кодом страны.");

  const record = await deps.registry.get(clinicId);
  const client = await deps.registry.client(clinicId);
  const source = await deps.registry.bookingSource(record, client);
  let appointmentId: number;
  let patientId: number;
  let isNew: boolean;
  try {
    const created = await client.createAppointment({
      branch_id: body.branchId,
      master_id: body.doctorId,
      service_ids: body.serviceIds.join(","),
      day: body.day,
      time_from: body.time,
      country_id: record.defaultCountryId,
      source,
      cl_name: titleCaseName(p.fullName),
      cl_dob: isoDateToMyDocDob(p.birthDate),
      // TODO(verify): MyDoc sex codes — the docs give 0/1 without names; we use 1 = male.
      cl_sex: p.sex === "male" ? 1 : 0,
      cl_phone: phone,
      cl_resident: p.resident ? 1 : 0,
      ...(p.resident ? { cl_iin: p.iin! } : { cl_passport: p.passport! }),
      cl_need_update: 0,
    });
    appointmentId = created.id;
    patientId = created.patient_id;
    isNew = created.is_new_patient === true || Number(created.is_new_patient) === 1;
  } catch (error) {
    if (!isMyDocError(error) || (error.kind !== "timeout" && error.kind !== "network")) throw error;
    // The request may have reached MyDoc. Find the card by IIN and the visit in /journal before
    // anyone repeats it. A non-resident has no IIN to look up: the error goes to the app as is.
    const found = p.resident ? await findByIin(deps, clinicId, p.iin!, body) : null;
    if (!found) throw error;
    appointmentId = found.row.id;
    patientId = found.patientId;
    // Unknown whether MyDoc created the card just now: link only on the phone rule below.
    isNew = false;
  }

  let linked = false;
  if (account) {
    linked = isNew || (await cardPhone(deps, clinicId, patientId)) === account.user.phone;
    if (linked) {
      const others = (await deps.storage.memberships.listByUser(account.user.id, "patient")).filter(
        (m) => m.clinicId !== clinicId,
      );
      await deps.storage.memberships.replaceForRole(account.user.id, "patient", [
        ...others,
        {
          userId: account.user.id,
          role: "patient",
          clinicId,
          mydocPatientId: patientId,
          mydocUserId: null,
          branchIds: [],
          linkedAt: now,
          linkedBy: "booking",
        },
      ]);
    }
  }

  await deps.storage.idempotency.put({
    userId: userKey,
    key: idempotencyKey,
    requestHash: hash,
    clinicId,
    appointmentId,
    patientId,
    linked,
    expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
  });
  deps.directory.invalidateDoctorSlots(clinicId, body.doctorId);
  // No personal data in the audit: who (account or «guest»), what, where, and the consent version.
  await audit(deps, auth, auth ? "appointment.create.first" : "appointment.create.guest", {
    clinicId,
    entity: "appointment",
    entityId: appointmentId,
  });
  await audit(deps, auth, `consent.first-booking.${CONSENT_VERSION}`, {
    clinicId,
    entity: "appointment",
    entityId: appointmentId,
  });
  if (linked) {
    await audit(deps, auth, "card.link.first-booking", { clinicId, entity: "patient" });
  }

  const row = await loadVisit(deps, clinicId, patientId, appointmentId);
  return { appointment: await toAppointment(deps, clinicId, row, now), linked, replayed: false };
}

/** The visit just booked, on the card MyDoc returned — never another patient's row. */
async function loadVisit(
  deps: GatewayDeps,
  clinicId: string,
  patientId: number,
  id: number,
): Promise<MyDocJournalRecord> {
  const client = await deps.registry.client(clinicId);
  const res = await client.journal(
    { id, limit: 5 },
    { maxPages: 1, priority: PRIORITY.interactive },
  );
  const row = res.items.find((r) => r.id === id && r.patient_id === patientId);
  if (!row) throw new AppError("NOT_FOUND", "Запись не найдена.");
  return row;
}

async function cardPhone(
  deps: GatewayDeps,
  clinicId: string,
  patientId: number,
): Promise<string | null> {
  try {
    const client = await deps.registry.client(clinicId);
    const res = await client.patients(
      { id: patientId, limit: 1 },
      { maxPages: 1, priority: PRIORITY.interactive },
    );
    const card = res.items.find((c) => c.id === patientId);
    return card?.phone ? normalizePhone(card.phone) : null;
  } catch {
    // Could not check: do not link. The patient sees «карточка не привязана» and can retry later.
    return null;
  }
}

async function findByIin(
  deps: GatewayDeps,
  clinicId: string,
  iin: string,
  body: FirstAppointmentBody,
): Promise<{ patientId: number; row: MyDocJournalRecord } | null> {
  try {
    const client = await deps.registry.client(clinicId);
    const res = await client.patients(
      { iin, limit: 5 },
      { maxPages: 1, priority: PRIORITY.interactive },
    );
    const card = res.items.find((c) => c.iin === iin);
    if (!card) return null;
    const row = await findBooked(deps, clinicId, card.id, body);
    return row ? { patientId: card.id, row } : null;
  } catch {
    return null;
  }
}
