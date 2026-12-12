import { MyDocError, PRIORITY, type MyDocJournalRecord } from "@mydoc/mydoc-client";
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
import { bodyHash, findBooked, toAppointment, validAppointmentId } from "./appointments";
import { runBookingAttempt, unknownBookingStatus } from "./bookingAttempt";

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
 *   MyDoc has just created it using the verified account phone. An existing card needs
 *   the identity provider's evidence; a phone or IIN typed into the form is not proof.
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
  const record = await deps.registry.get(clinicId);
  if (record.source === "mydoc" && !deps.config.mydocAllowFirstBooking) {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "Первая запись в эту клинику доступна через регистратуру.",
    );
  }
  const auth = booker.kind === "patient" ? booker.auth : null;
  const account = auth && (await deps.registry.allowsAccountAccess(clinicId)) ? auth : null;
  const userKey = auth ? auth.user.id : GUEST_USER;

  const p = body.patient;
  const result = await runBookingAttempt(
    deps.storage.idempotency,
    {
      userId: userKey,
      key: idempotencyKey,
      requestHash: bodyHash(body),
      clinicId,
      operation: "first",
    },
    async () => {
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
      const phone = p.phone ? normalizePhone(p.phone) : (account?.user.phone ?? null);
      if (!phone)
        throw new AppError("VALIDATION", "Укажите номер телефона полностью, с кодом страны.");
      const client = await deps.registry.client(clinicId);
      const source = await deps.registry.bookingSource(record, client);
      return async () => {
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
          // TODO(verify): The docs list 0/1 without names; use 1 for male.
          cl_sex: p.sex === "male" ? 1 : 0,
          cl_phone: phone,
          cl_resident: p.resident ? 1 : 0,
          ...(p.resident ? { cl_iin: p.iin! } : { cl_passport: p.passport! }),
          cl_need_update: 0,
        });
        if (!validAppointmentId(created?.id) || !validAppointmentId(created.patient_id)) {
          throw new MyDocError({ kind: "bad_response", method: "POST", path: "/appointments" });
        }
        return {
          appointmentId: created.id,
          patientId: created.patient_id,
          newPatient: created.is_new_patient === true || Number(created.is_new_patient) === 1,
        };
      };
    },
    async (startedAt) => {
      // MyDoc must not be searched by a guest's unverified identifiers after an unknown write.
      const phone = normalizePhone(p.phone ?? account?.user.phone ?? "");
      const found =
        record.source === "mock" && p.resident && phone
          ? await findByIin(deps, clinicId, p.iin!, phone, body, startedAt)
          : null;
      return found ? { appointmentId: found.row.id, patientId: found.patientId } : null;
    },
    () => deps.directory.invalidateDoctorSlots(clinicId, body.doctorId),
  );

  let linked = false;
  if (account && record.source === "mock") {
    const mine = await deps.storage.memberships.listByUser(account.user.id, "patient");
    const existing = mine.find((m) => m.clinicId === clinicId);
    linked = existing?.mydocPatientId === result.patientId;
    if (
      !existing?.mydocPatientId &&
      result.newPatient &&
      normalizePhone(p.phone ?? account.user.phone) === account.user.phone &&
      (await cardPhone(deps, clinicId, result.patientId)) === account.user.phone
    ) {
      await deps.storage.memberships.replaceForRole(account.user.id, "patient", [
        ...mine.filter((membership) => membership.clinicId !== clinicId),
        {
          userId: account.user.id,
          role: "patient",
          clinicId,
          mydocPatientId: result.patientId,
          mydocUserId: null,
          branchIds: [],
          linkedAt: now,
          linkedBy: "booking",
        },
      ]);
      linked = true;
      await audit(deps, auth, "card.link.first-booking", { clinicId, entity: "patient" });
    }
  }

  if (result.committed) {
    await audit(deps, auth, auth ? "appointment.create.first" : "appointment.create.guest", {
      clinicId,
      entity: "appointment",
      entityId: result.appointmentId,
    });
    await audit(deps, auth, `consent.first-booking.${CONSENT_VERSION}`, {
      clinicId,
      entity: "appointment",
      entityId: result.appointmentId,
    });
  }
  const row = await loadVisit(deps, clinicId, result.patientId, result.appointmentId).catch(
    (error: unknown) => {
      throw unknownBookingStatus(error);
    },
  );
  return {
    appointment: await toAppointment(deps, clinicId, row, now),
    linked,
    replayed: result.replayed,
  };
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
  phone: string,
  body: FirstAppointmentBody,
  startedAt: Date,
): Promise<{ patientId: number; row: MyDocJournalRecord } | null> {
  try {
    const client = await deps.registry.client(clinicId);
    const res = await client.patients(
      { iin, limit: 5 },
      { maxPages: 1, priority: PRIORITY.interactive },
    );
    const matches = res.items.filter((c) => c.iin === iin);
    if (res.truncated || matches.length !== 1) return null;
    const card = matches[0]!;
    if (normalizePhone(card.phone ?? "") !== phone) return null;
    const row = await findBooked(deps, clinicId, card.id, body, startedAt);
    return row ? { patientId: card.id, row } : null;
  } catch {
    return null;
  }
}
