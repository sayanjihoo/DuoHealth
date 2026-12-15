import {
  isMyDocError,
  PRIORITY,
  ProposedMethods,
  type MyDocJournalRecord,
  type MyDocPatient,
} from "@mydoc/mydoc-client";
import {
  AppError,
  formatPhone,
  maskIin,
  normalizePhone,
  todayInMyDoc,
  validateProtocolValues,
  type AppointmentStatus,
  type DoctorAppointment,
  type HistoryAppointment,
  type HistoryVisit,
  type PatientCard,
  type PatientHistoryResponse,
  type PatientRef,
  type Protocol,
  type ProtocolTemplate,
  type SaveProtocolBody,
  type ScheduleItem,
  type ScheduleResponse,
} from "@mydoc/shared";
import type { AuthContext } from "../auth/sessions";
import { audit, type GatewayDeps } from "../http/context";
import { statusOf, timesOf } from "../patient/appointments";
import { seeingDataToText } from "../patient/records";
import { DRAFT_TEMPLATES, draftStoreFor } from "./protocolDrafts";
import type { MembershipRecord } from "../storage/types";
import { unixToMyDocDate, unixToMyDocTime } from "@mydoc/shared";

/**
 * Doctor cabinet rules (AGENTS.md §8.5, docs/security.md):
 * - schedule — only the doctor's own visits (master_id from the session), only allowed branches;
 * - a patient card and history — only if the patient has at least one visit to this doctor in
 *   this clinic; history stays inside this clinic;
 * - protocol and visit status — only for the doctor's own visit.
 */

export function doctorId(m: MembershipRecord): number {
  if (!m.mydocUserId) throw new AppError("FORBIDDEN", "Нет доступа к расписанию этой клиники.");
  return m.mydocUserId;
}

function branchAllowed(m: MembershipRecord, branchId: number): boolean {
  return m.branchIds.length === 0 || m.branchIds.includes(branchId);
}

function ageFrom(dob: string | null, today: string): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return null;
  const [by, bm, bd] = dob.slice(0, 10).split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

function sexOf(value: unknown): PatientRef["sex"] {
  if (Number(value) === 1) return "male";
  if (Number(value) === 0) return "female";
  return null;
}

function toPatientRef(
  p: Pick<MyDocPatient, "id" | "fio" | "dob" | "sex">,
  today: string,
): PatientRef {
  return { id: p.id, name: p.fio, age: ageFrom(p.dob, today), sex: sexOf(p.sex) };
}

/** journal reg_from: the documentation example has the key with a trailing space. TODO(verify) */
function fromApp(row: MyDocJournalRecord): boolean {
  const value = row.reg_from ?? row["reg_from "];
  return String(value ?? "").toLowerCase() === "mobile";
}

async function toScheduleItem(
  deps: GatewayDeps,
  clinicId: string,
  row: MyDocJournalRecord,
  patient: PatientRef,
): Promise<ScheduleItem> {
  const [place, services] = await Promise.all([
    deps.directory.place(clinicId, row.branch_id),
    deps.directory.serviceMap(clinicId).catch(() => new Map()),
  ]);
  const t = timesOf(row);
  const durationSec = row.details.reduce((sum, d) => sum + (Number(d.duration) || 0), 0);
  return {
    id: row.id,
    place,
    day: t.day,
    timeFrom: t.timeFrom,
    timeTo: t.timeTo,
    durationMin: Math.round(durationSec / 60),
    services: row.details.map((d) => ({
      id: d.service_id,
      name: services.get(d.service_id)?.name ?? `Услуга №${d.service_id}`,
    })),
    patient,
    status: statusOf(row),
    fromApp: fromApp(row),
  };
}

/** Day schedule of the doctor (ТЗ 5.1, 5.2): GET /journal?master_id=&day=. */
export async function schedule(
  deps: GatewayDeps,
  m: MembershipRecord,
  date: string,
  branchId: number | undefined,
  now: Date,
): Promise<ScheduleResponse> {
  const me = doctorId(m);
  if (branchId !== undefined && !branchAllowed(m, branchId)) {
    throw new AppError("FORBIDDEN", "Нет доступа к этому филиалу.");
  }
  const client = await deps.registry.client(m.clinicId);
  const res = await client.journal(
    { master_id: me, day: date, limit: 100 },
    { maxPages: 3, priority: PRIORITY.interactive },
  );
  const rows = res.items.filter(
    (r) =>
      r.master_id === me &&
      Number(r.rec_status) === 1 &&
      branchAllowed(m, r.branch_id) &&
      (branchId === undefined || r.branch_id === branchId) &&
      timesOf(r).day === date,
  );
  const today = todayInMyDoc(now);
  const patients = await deps.directory.patientBriefs(
    m.clinicId,
    rows.map((r) => r.patient_id),
  );
  const items = await Promise.all(
    rows.map((r) => {
      const p = patients.get(r.patient_id);
      const ref = p
        ? toPatientRef(p, today)
        : { id: r.patient_id, name: `Пациент №${r.patient_id}`, age: null, sex: null };
      return toScheduleItem(deps, m.clinicId, r, ref);
    }),
  );
  items.sort((a, b) => a.timeFrom.localeCompare(b.timeFrom));
  return { date, doctor: await deps.directory.doctor(m.clinicId, me), items };
}

/** «Готовы результаты приёма» for the patient of this visit (see Notifications.visitResults). */
export async function notifyResults(
  deps: GatewayDeps,
  clinicId: string,
  row: MyDocJournalRecord,
): Promise<void> {
  const t = timesOf(row);
  await deps.notifications.visitResults(clinicId, {
    id: row.id,
    patientId: row.patient_id,
    day: t.day,
    time: t.timeFrom,
  });
}

/** The doctor's own visit, or NOT_FOUND — never another doctor's. */
export async function loadOwnVisit(
  deps: GatewayDeps,
  m: MembershipRecord,
  id: number,
): Promise<MyDocJournalRecord> {
  const me = doctorId(m);
  const client = await deps.registry.client(m.clinicId);
  const res = await client.journal(
    { id, limit: 5 },
    { maxPages: 1, priority: PRIORITY.interactive },
  );
  const row = res.items.find(
    (r) => r.id === id && r.master_id === me && branchAllowed(m, r.branch_id),
  );
  if (!row) throw new AppError("NOT_FOUND", "Запись не найдена в вашем расписании.");
  return row;
}

export async function appointmentDetails(
  deps: GatewayDeps,
  m: MembershipRecord,
  id: number,
  now: Date,
): Promise<DoctorAppointment> {
  const row = await loadOwnVisit(deps, m, id);
  const record = await deps.registry.get(m.clinicId);
  const patients = await deps.directory.patientBriefs(m.clinicId, [row.patient_id]);
  const p = patients.get(row.patient_id);
  const today = todayInMyDoc(now);
  const item = await toScheduleItem(
    deps,
    m.clinicId,
    row,
    p
      ? toPatientRef(p, today)
      : { id: row.patient_id, name: `Пациент №${row.patient_id}`, age: null, sex: null },
  );
  const active = item.status !== "cancelled";
  return {
    ...item,
    comment: row.comment ?? null,
    actions: {
      setStatus: active && record.capabilities.visitStatus !== "unavailable" && item.day <= today,
      protocol:
        record.capabilities.protocols === "unavailable" && !draftsOn(deps, record)
          ? "unavailable"
          : active
            ? "edit"
            : "view",
      documents:
        record.capabilities.documents === "unavailable" ? "unavailable" : active ? "edit" : "view",
    },
  };
}

const STATUS_CODE: Record<"came" | "noShow" | "waiting", 1 | 2 | 3> = {
  waiting: 1,
  came: 2,
  noShow: 3,
};

/** ТЗ 5.6: «пациент пришёл» / «не пришёл» — proposed method, demo clinics only. */
export async function setVisitStatus(
  deps: GatewayDeps,
  auth: AuthContext,
  m: MembershipRecord,
  id: number,
  status: "came" | "noShow" | "waiting",
  now: Date,
): Promise<DoctorAppointment> {
  const record = await deps.registry.get(m.clinicId);
  if (record.source !== "mock" || record.capabilities.visitStatus === "unavailable") {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "Сменить статус приёма можно только в МИС: в API MyDoc нет такого метода.",
    );
  }
  const row = await loadOwnVisit(deps, m, id);
  if (statusOf(row) === "cancelled") throw new AppError("APPOINTMENT_CANCELLED");
  if (timesOf(row).day > todayInMyDoc(now)) {
    throw new AppError("CONFLICT", "Отметить приём можно в день приёма.");
  }
  const client = await deps.registry.client(m.clinicId);
  await new ProposedMethods(client).setVisitStatus(id, {
    status: STATUS_CODE[status],
    author_id: doctorId(m),
  });
  await audit(deps, auth, "visit.status", {
    clinicId: m.clinicId,
    entity: "appointment",
    entityId: id,
  });
  return appointmentDetails(deps, m, id, now);
}

/** A patient is visible to the doctor only with at least one visit to this doctor here. */
async function assertOwnPatient(deps: GatewayDeps, m: MembershipRecord, patientId: number) {
  const client = await deps.registry.client(m.clinicId);
  const res = await client.journal(
    { patient_id: patientId, master_id: doctorId(m), limit: 1 },
    { maxPages: 1, priority: PRIORITY.interactive },
  );
  const ok = res.items.some((r) => r.patient_id === patientId && r.master_id === doctorId(m));
  if (!ok) throw new AppError("NOT_FOUND", "Пациента нет среди ваших пациентов в этой клинике.");
}

/** ТЗ 5.3–5.5: card within the doctor's rights, visits with protocols, appointments here. */
export async function patientHistory(
  deps: GatewayDeps,
  m: MembershipRecord,
  patientId: number,
  now: Date,
): Promise<PatientHistoryResponse> {
  await assertOwnPatient(deps, m, patientId);
  const client = await deps.registry.client(m.clinicId);
  const [patients, seeing, journal] = await Promise.all([
    client.patients({ id: patientId, limit: 5 }, { maxPages: 1, priority: PRIORITY.interactive }),
    client.patientSeeing(
      { patient_id: patientId, limit: 100 },
      { maxPages: 3, priority: PRIORITY.interactive },
    ),
    client.journal(
      { patient_id: patientId, limit: 100 },
      { maxPages: 3, priority: PRIORITY.interactive },
    ),
  ]);
  const p = patients.items.find((x) => x.id === patientId);
  if (!p) throw new AppError("NOT_FOUND", "Карточка пациента не найдена.");
  const today = todayInMyDoc(now);
  const phone = p.phone ? normalizePhone(p.phone) : null;
  const card: PatientCard = {
    ...toPatientRef(p, today),
    birthDate: p.dob && /^\d{4}-\d{2}-\d{2}/.test(p.dob) ? p.dob.slice(0, 10) : null,
    phone: phone ? formatPhone(phone) : null,
    iinMasked: p.iin ? maskIin(p.iin) : null,
    clinicId: m.clinicId,
  };

  const ownVisits = seeing.items
    .filter((s) => s.patient_id === patientId && branchAllowed(m, s.branch_id))
    .sort((a, b) => b.create_date - a.create_date);
  const doctorIds = [
    ...new Set([...ownVisits.map((s) => s.user_id), ...journal.items.map((r) => r.master_id)]),
  ];
  const doctors = await deps.directory.doctors(m.clinicId, doctorIds);
  const services = await deps.directory.serviceMap(m.clinicId).catch(() => new Map());

  const visits: HistoryVisit[] = await Promise.all(
    ownVisits.map(async (s) => ({
      id: s.id,
      place: await deps.directory.place(m.clinicId, s.branch_id),
      day: unixToMyDocDate(s.create_date),
      time: unixToMyDocTime(s.create_date),
      doctor: doctors.get(s.user_id)!,
      groups: [...s.details]
        .sort((a, b) => a.group_num - b.group_num)
        .map((g) => ({ title: g.group_name || "Без названия", text: seeingDataToText(g.data) }))
        .filter((g) => g.text.length > 0),
    })),
  );
  const appointments: HistoryAppointment[] = await Promise.all(
    journal.items
      .filter((r) => r.patient_id === patientId && branchAllowed(m, r.branch_id))
      .map(async (r) => {
        const t = timesOf(r);
        return {
          id: r.id,
          place: await deps.directory.place(m.clinicId, r.branch_id),
          day: t.day,
          timeFrom: t.timeFrom,
          doctor: doctors.get(r.master_id)!,
          services: r.details.map(
            (d) => services.get(d.service_id)?.name ?? `Услуга №${d.service_id}`,
          ),
          status: statusOf(r) as AppointmentStatus,
        };
      }),
  );
  appointments.sort((a, b) => `${b.day} ${b.timeFrom}`.localeCompare(`${a.day} ${a.timeFrom}`));
  return { patient: card, visits, appointments };
}

// ---------- protocols (ТЗ 5.7–5.9) ----------

type ClinicRecordOf = Awaited<ReturnType<GatewayDeps["registry"]["get"]>>;

/** A live MyDoc clinic without a protocol method: DuoHealth drafts (doctor/protocolDrafts.ts). */
function draftsOn(deps: GatewayDeps, record: ClinicRecordOf): boolean {
  return (
    deps.config.protocolDrafts &&
    record.source === "mydoc" &&
    record.capabilities.protocols === "unavailable"
  );
}

async function protocolBackend(
  deps: GatewayDeps,
  clinicId: string,
): Promise<{ kind: "proposed"; proposed: ProposedMethods } | { kind: "draft" }> {
  const record = await deps.registry.get(clinicId);
  if (draftsOn(deps, record)) return { kind: "draft" };
  if (record.source !== "mock" || record.capabilities.protocols === "unavailable") {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "Шаблоны и сохранение протоколов требуют метода API MyDoc, которого пока нет.",
    );
  }
  return { kind: "proposed", proposed: new ProposedMethods(await deps.registry.client(clinicId)) };
}

export async function listTemplates(deps: GatewayDeps, m: MembershipRecord) {
  doctorId(m);
  const backend = await protocolBackend(deps, m.clinicId);
  const templates = backend.kind === "draft" ? DRAFT_TEMPLATES : await backend.proposed.templates();
  return {
    templates: templates.map((t) => ({ id: t.id, name: t.name, kind: t.kind })),
    mode: backend.kind === "draft" ? ("draft" as const) : ("demo" as const),
  };
}

export async function getTemplate(
  deps: GatewayDeps,
  m: MembershipRecord,
  id: number,
): Promise<ProtocolTemplate> {
  doctorId(m);
  const backend = await protocolBackend(deps, m.clinicId);
  if (backend.kind === "draft") {
    const template = DRAFT_TEMPLATES.find((t) => t.id === id);
    if (!template) throw new AppError("NOT_FOUND", "Шаблон не найден.");
    return template;
  }
  try {
    return await backend.proposed.template(id);
  } catch (error) {
    if (isMyDocError(error) && error.httpStatus === 404)
      throw new AppError("NOT_FOUND", "Шаблон не найден.");
    throw error;
  }
}

function toProtocol(
  saved: {
    journal_id: number;
    template_id: number;
    status: "draft" | "final";
    values: Record<string, unknown>;
    updated_at: number;
  },
  mode: "demo" | "draft" = "demo",
): Protocol {
  return {
    appointmentId: saved.journal_id,
    templateId: saved.template_id,
    status: saved.status,
    values: saved.values as Protocol["values"],
    updatedAt: new Date(saved.updated_at * 1000).toISOString(),
    mode,
  };
}

export async function getProtocol(
  deps: GatewayDeps,
  m: MembershipRecord,
  appointmentId: number,
): Promise<Protocol | null> {
  await loadOwnVisit(deps, m, appointmentId);
  const backend = await protocolBackend(deps, m.clinicId);
  if (backend.kind === "draft") {
    const draft = draftStoreFor(deps, deps.now).get(m.clinicId, appointmentId);
    return draft ? toProtocol(draft, "draft") : null;
  }
  const saved = await backend.proposed.protocol(appointmentId);
  return saved ? toProtocol(saved) : null;
}

/**
 * Saves the protocol of the doctor's own visit. Values are checked against the template here
 * (same rules as the app and the MIS), so the doctor gets field-level messages.
 */
export async function saveProtocol(
  deps: GatewayDeps,
  auth: AuthContext,
  m: MembershipRecord,
  appointmentId: number,
  body: SaveProtocolBody,
): Promise<Protocol> {
  const row = await loadOwnVisit(deps, m, appointmentId);
  if (statusOf(row) === "cancelled") throw new AppError("APPOINTMENT_CANCELLED");
  const backend = await protocolBackend(deps, m.clinicId);
  // «Итоговый» means «in MyDoc»: without a MyDoc method only a DuoHealth draft is honest.
  if (backend.kind === "draft" && body.status === "final") {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "Итоговый протокол сохраняется в MyDoc, а метода API для этого пока нет. Сохраните черновик.",
    );
  }
  const template = await getTemplate(deps, m, body.templateId);
  const fields = validateProtocolValues(template, body.values, body.status);
  if (Object.keys(fields).length) {
    throw new AppError(
      "VALIDATION",
      body.status === "final"
        ? "Заполните обязательные поля протокола."
        : "Проверьте поля протокола.",
      { fields },
    );
  }
  if (backend.kind === "draft") {
    const draft = draftStoreFor(deps, deps.now).save(m.clinicId, {
      journal_id: appointmentId,
      template_id: body.templateId,
      values: body.values,
      author_id: doctorId(m),
    });
    await audit(deps, auth, "protocol.draft", {
      clinicId: m.clinicId,
      entity: "appointment",
      entityId: appointmentId,
    });
    return toProtocol(draft, "draft");
  }
  const proposed = backend.proposed;
  const before = body.status === "final" ? await proposed.protocol(appointmentId) : null;
  const saved = await proposed
    .saveProtocol(appointmentId, {
      template_id: body.templateId,
      author_id: doctorId(m),
      values: body.values,
      status: body.status,
    })
    .catch((error: unknown) => {
      if (isMyDocError(error) && error.httpStatus === 409) {
        throw new AppError("CONFLICT", "Итоговый протокол уже опубликован.");
      }
      throw error;
    });
  await audit(deps, auth, `protocol.${body.status}`, {
    clinicId: m.clinicId,
    entity: "appointment",
    entityId: appointmentId,
  });
  // The patient hears about it once: when the protocol becomes final, not on each later edit.
  if (saved.status === "final" && before?.status !== "final") {
    await notifyResults(deps, m.clinicId, row);
  }
  return toProtocol(saved);
}
