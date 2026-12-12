import { PRIORITY, ProposedMethods, type MyDocPatientSeeing } from "@mydoc/mydoc-client";
import {
  AppError,
  formatPhone,
  maskIin,
  normalizeMyDocDay,
  normalizePhone,
  unixToMyDocDate,
  unixToMyDocTime,
  type BonusesResponse,
  type Payment,
  type PatientFilesResponse,
  type PatientProfileResponse,
  type PaymentsResponse,
  type Receipt,
  type Visit,
  type VisitSummary,
} from "@mydoc/shared";
import type { GatewayDeps } from "../http/context";
import type { MembershipRecord } from "../storage/types";

const MAX_TEXT = 20_000;

/**
 * The format of /patientseeing `details[].data` is not documented (AGENTS.md §6.3). Whatever it
 * is, the app gets plain text: tags are stripped, structures are flattened, nothing is rendered
 * as HTML. TODO(verify) with a live response.
 */
export function seeingDataToText(data: unknown): string {
  const flatten = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (Array.isArray(value)) return value.map(flatten).filter(Boolean).join("\n");
    if (typeof value === "object") {
      return Object.entries(value as Record<string, unknown>)
        .map(([k, v]) => {
          const text = flatten(v);
          return text ? `${k}: ${text}` : "";
        })
        .filter(Boolean)
        .join("\n");
    }
    return "";
  };
  return flatten(data)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT);
}

async function toVisitSummary(
  deps: GatewayDeps,
  clinicId: string,
  s: MyDocPatientSeeing,
): Promise<VisitSummary> {
  const [place, doctor] = await Promise.all([
    deps.directory.place(clinicId, s.branch_id),
    deps.directory.doctor(clinicId, s.user_id),
  ]);
  const journalId = place.source === "mock" && "journal_id" in s ? s.journal_id : undefined;
  const appointmentId =
    typeof journalId === "number" && Number.isSafeInteger(journalId) && journalId > 0
      ? journalId
      : undefined;
  const groups = [...s.details].sort((a, b) => a.group_num - b.group_num);
  return {
    id: s.id,
    ...(appointmentId !== undefined ? { appointmentId } : {}),
    place,
    day: unixToMyDocDate(s.create_date),
    time: unixToMyDocTime(s.create_date),
    doctor,
    sections: [...new Set(groups.map((g) => g.group_name).filter(Boolean))].slice(0, 4),
  };
}

// MyDoc confirmed that only status 1 is visible to the patient (docs/questions.md).
const PUBLISHED_STATUS = 1;

function isPublished({ status }: MyDocPatientSeeing): boolean {
  return status === PUBLISHED_STATUS || status === String(PUBLISHED_STATUS);
}

function requirePatient(m: MembershipRecord): number {
  if (!m.mydocPatientId) throw new AppError("FORBIDDEN", "Нет доступа к данным этой клиники.");
  return m.mydocPatientId;
}

/** Visits with protocols of the patient in one clinic (GET /patientseeing?patient_id=). */
export async function listVisits(
  deps: GatewayDeps,
  membership: MembershipRecord,
): Promise<VisitSummary[]> {
  const patientId = requirePatient(membership);
  const client = await deps.registry.client(membership.clinicId);
  const res = await client.patientSeeing(
    { patient_id: patientId, status: PUBLISHED_STATUS, limit: 100 },
    { maxPages: 5, priority: PRIORITY.normal },
  );
  const own = res.items.filter((s) => s.patient_id === patientId && isPublished(s));
  own.sort((a, b) => b.create_date - a.create_date);
  return Promise.all(own.map((s) => toVisitSummary(deps, membership.clinicId, s)));
}

export async function getVisit(
  deps: GatewayDeps,
  membership: MembershipRecord,
  id: number,
): Promise<Visit> {
  const patientId = requirePatient(membership);
  const client = await deps.registry.client(membership.clinicId);
  const res = await client.patientSeeing(
    { id, status: PUBLISHED_STATUS, limit: 5 },
    { maxPages: 1, priority: PRIORITY.interactive },
  );
  const seeing = res.items.find((s) => s.id === id && s.patient_id === patientId && isPublished(s));
  if (!seeing) throw new AppError("NOT_FOUND", "Приём не найден.");
  const summary = await toVisitSummary(deps, membership.clinicId, seeing);
  const groups = [...seeing.details]
    .sort((a, b) => a.group_num - b.group_num || a.detail_id - b.detail_id)
    .map((g) => ({ title: g.group_name || "Без названия", text: seeingDataToText(g.data) }))
    .filter((g) => g.text.length > 0);
  return { ...summary, groups };
}

function dayOf(value: string | number): string {
  try {
    return normalizeMyDocDay(value);
  } catch {
    return typeof value === "number" ? unixToMyDocDate(value) : String(value).slice(0, 10);
  }
}

/**
 * Payment history and fiscal receipts of the patient in ONE clinic (ТЗ 4.10: separately per
 * clinic). Cash-desk methods (POST /payments) are never called from here.
 */
export async function listPayments(
  deps: GatewayDeps,
  membership: MembershipRecord,
): Promise<PaymentsResponse> {
  const patientId = requirePatient(membership);
  const clinicId = membership.clinicId;
  const record = await deps.registry.get(clinicId);
  const client = await deps.registry.client(clinicId);
  const [payments, checks] = await Promise.all([
    client.journalPayments(
      { client_id: patientId, status: 1, limit: 100 },
      { maxPages: 5, priority: PRIORITY.normal },
    ),
    client.paymentChecks({ patient_id: patientId, status: 1, limit: 100 }, PRIORITY.normal),
  ]);

  const paymentItems: Payment[] = await Promise.all(
    payments.items
      .filter(
        (p) =>
          p.client_id === patientId &&
          Number(p.status) === 1 &&
          (p.operation_type === "income" || p.operation_type === "refund"),
      )
      .map(async (p) => ({
        id: p.id,
        place: await deps.directory.place(clinicId, p.branch_id),
        day: dayOf(p.date),
        amount: Math.abs(Number(p.money) || 0),
        kind: p.operation_type === "refund" ? ("refund" as const) : ("payment" as const),
        appointmentId: p.record_id ?? null,
      })),
  );
  const receipts: Receipt[] = await Promise.all(
    checks.items
      .filter((c) => c.patient_id === patientId && Number(c.status) === 1)
      .map(async (c) => ({
        id: c.id,
        place: await deps.directory.place(clinicId, c.branch_id),
        day: dayOf(c.time),
        number: c.number,
        amount: Number(c.money) || 0,
        url: safeUrl(c.url, record.source === "mock" ? undefined : deps.config.mydocFileOrigins),
      })),
  );
  paymentItems.sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id);
  receipts.sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id);
  const totalPaid = paymentItems.reduce(
    (sum, p) => sum + (p.kind === "refund" ? -p.amount : p.amount),
    0,
  );
  return {
    payments: paymentItems,
    receipts,
    totalPaid,
    onlinePayment: record.capabilities.onlinePayment ?? "unavailable",
  };
}

/** The live allowlist requires HTTPS. The synthetic provider can serve local HTTP assets. */
export function safeUrl(url: string | null, allowedOrigins?: readonly string[]): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return null;
    if (allowedOrigins) {
      return parsed.protocol === "https:" && allowedOrigins.includes(parsed.origin)
        ? parsed.toString()
        : null;
    }
    const local = ["127.0.0.1", "localhost", "[::1]", "mock.test"].includes(parsed.hostname);
    return parsed.protocol === "https:" || (parsed.protocol === "http:" && local)
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

// ---------- documents, lab results, media, bonuses (ТЗ 4.6–4.9, 6) ----------

/**
 * Files of the patient in one clinic. No MyDoc method exists yet: demo clinics answer through
 * proposed methods, live clinics get CAPABILITY_UNAVAILABLE. Nothing is stored on the gateway
 * (ТЗ 6: no own storage) — links point at the MIS.
 */
export async function listFiles(
  deps: GatewayDeps,
  membership: MembershipRecord,
): Promise<PatientFilesResponse> {
  const patientId = requirePatient(membership);
  const record = await deps.registry.get(membership.clinicId);
  const caps = record.capabilities;
  if (
    record.source !== "mock" ||
    (caps.documents === "unavailable" &&
      caps.labResults === "unavailable" &&
      caps.media === "unavailable")
  ) {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "Документы, анализы и снимки появятся, когда в API MyDoc будут такие методы.",
    );
  }
  const proposed = new ProposedMethods(await deps.registry.client(membership.clinicId));
  const [docs, labs, media] = await Promise.all([
    caps.documents !== "unavailable" ? proposed.documents(patientId) : Promise.resolve([]),
    caps.labResults !== "unavailable" ? proposed.labResults(patientId) : Promise.resolve([]),
    caps.media !== "unavailable" ? proposed.media(patientId) : Promise.resolve([]),
  ]);
  const place = (branchId: number) => deps.directory.place(membership.clinicId, branchId);
  const base = async (x: {
    id: number;
    branch_id: number;
    date: string;
    title: string;
    journal_id: number | null;
  }) => ({
    id: x.id,
    place: await place(x.branch_id),
    day: dayOf(x.date),
    title: x.title,
    appointmentId: x.journal_id ?? null,
  });
  return {
    mode: "demo",
    documents: await Promise.all(
      docs.map(async (d) => ({
        ...(await base(d)),
        kind: d.kind,
        url: safeUrl(d.file_url),
        mime: d.mime,
        signed: Boolean(d.signed),
      })),
    ),
    labResults: await Promise.all(
      labs.map(async (l) => ({
        ...(await base(l)),
        kind: "lab",
        url: safeUrl(l.file_url),
        mime: "text/html",
        signed: false,
        status: l.status === "ready" ? ("ready" as const) : ("pending" as const),
        items: l.items.map((i) => ({
          name: i.name,
          value: i.value,
          unit: i.unit,
          reference: i.reference,
        })),
      })),
    ),
    media: await Promise.all(
      media.map(async (m) => ({
        ...(await base(m)),
        kind: m.kind,
        url: safeUrl(m.file_url),
        mime: m.mime,
        signed: false,
      })),
    ),
  };
}

export async function getBonuses(
  deps: GatewayDeps,
  membership: MembershipRecord,
): Promise<BonusesResponse> {
  const patientId = requirePatient(membership);
  const record = await deps.registry.get(membership.clinicId);
  if (record.source !== "mock" || record.capabilities.bonuses === "unavailable") {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "Бонусы появятся, когда в API MyDoc будет такой метод.",
    );
  }
  const proposed = new ProposedMethods(await deps.registry.client(membership.clinicId));
  const b = await proposed.bonuses(patientId);
  return {
    mode: "demo",
    clinicId: membership.clinicId,
    balance: Number(b.balance) || 0,
    rules: b.rules ?? null,
    history: b.history.map((h) => ({
      day: dayOf(h.date),
      amount: Number(h.amount) || 0,
      reason: h.reason,
    })),
  };
}

// ---------- profile (ТЗ 4.1) ----------

/** The patient's card in every clinic (GET /patients?id=). Read only: no MyDoc edit method. */
export async function profile(
  deps: GatewayDeps,
  memberships: MembershipRecord[],
): Promise<PatientProfileResponse> {
  const names = new Map((await deps.registry.list()).map((c) => [c.id, c.name]));
  const unavailable: string[] = [];
  const cards = await Promise.all(
    memberships
      .filter((m) => m.mydocPatientId)
      .map(async (m) => {
        try {
          const client = await deps.registry.client(m.clinicId);
          const res = await client.patients(
            { id: m.mydocPatientId!, limit: 5 },
            { maxPages: 1, priority: PRIORITY.normal },
          );
          const p = res.items.find((x) => x.id === m.mydocPatientId);
          if (!p) return null;
          const phone = p.phone ? normalizePhone(p.phone) : null;
          return {
            clinicId: m.clinicId,
            clinicName: names.get(m.clinicId) ?? m.clinicId,
            fullName: p.fio,
            birthDate: p.dob && /^\d{4}-\d{2}-\d{2}/.test(p.dob) ? p.dob.slice(0, 10) : null,
            sex:
              Number(p.sex) === 1
                ? ("male" as const)
                : Number(p.sex) === 0
                  ? ("female" as const)
                  : null,
            phone: phone ? formatPhone(phone) : null,
            iinMasked: p.iin ? maskIin(p.iin) : null,
            address: [p.address, p.flat_num].filter(Boolean).join(", ") || null,
          };
        } catch {
          unavailable.push(m.clinicId);
          return null;
        }
      }),
  );
  return {
    cards: cards.filter((c): c is NonNullable<typeof c> => c !== null),
    editable: false,
    unavailableClinics: unavailable.map((id) => ({
      clinicId: id,
      clinicName: names.get(id) ?? id,
    })),
  };
}
