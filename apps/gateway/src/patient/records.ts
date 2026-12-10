import { PRIORITY, type MyDocPatientSeeing } from "@mydoc/mydoc-client";
import {
  AppError,
  normalizeMyDocDay,
  unixToMyDocDate,
  unixToMyDocTime,
  type Payment,
  type PaymentsResponse,
  type Receipt,
  type Visit,
  type VisitSummary,
} from "@mydoc/shared";
import type { GatewayDeps } from "../http/context";
import type { MembershipRecord } from "../storage/types";

const MAX_TEXT = 20_000;

/**
 * The format of /patient-seeing `details[].data` is not documented (AGENTS.md §6.3). Whatever it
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
  const groups = [...s.details].sort((a, b) => a.group_num - b.group_num);
  return {
    id: s.id,
    place,
    day: unixToMyDocDate(s.create_date),
    time: unixToMyDocTime(s.create_date),
    doctor,
    sections: [...new Set(groups.map((g) => g.group_name).filter(Boolean))].slice(0, 4),
  };
}

/**
 * The patient sees only finished protocols (ТЗ 6: «опубликованное для него»); a doctor's draft
 * has status 0 in the demo MIS. Status values of /patient-seeing are not documented —
 * TODO(verify) with the live API.
 */
function isPublished(s: MyDocPatientSeeing): boolean {
  return String(s.status) !== "0";
}

function requirePatient(m: MembershipRecord): number {
  if (!m.mydocPatientId) throw new AppError("FORBIDDEN", "Нет доступа к данным этой клиники.");
  return m.mydocPatientId;
}

/** Visits with protocols of the patient in one clinic (GET /patient-seeing?patient_id=). */
export async function listVisits(
  deps: GatewayDeps,
  membership: MembershipRecord,
): Promise<VisitSummary[]> {
  const patientId = requirePatient(membership);
  const client = await deps.registry.client(membership.clinicId);
  const res = await client.patientSeeing(
    { patient_id: patientId, limit: 100 },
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
    { id, limit: 5 },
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
        url: safeUrl(c.url),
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

/** Only http(s) links leave the gateway — a receipt URL must not become a javascript: link. */
function safeUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}
