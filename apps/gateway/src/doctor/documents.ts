import { isMyDocError, ProposedMethods, type ProposedDoctorDocument } from "@mydoc/mydoc-client";
import {
  AppError,
  validateProtocolValues,
  type CreateDocumentBody,
  type DoctorDocument,
  type ProtocolTemplate,
  type UpdateDocumentBody,
  type VisitDocumentsResponse,
} from "@mydoc/shared";
import type { AuthContext } from "../auth/sessions";
import { audit, type GatewayDeps } from "../http/context";
import { statusOf } from "../patient/appointments";
import { safeUrl } from "../patient/records";
import type { MembershipRecord } from "../storage/types";
import { doctorId, getTemplate, loadOwnVisit, notifyResults } from "./service";

/**
 * Documents the doctor issues at a visit (ТЗ 5.10): a certificate is filled from a template of
 * kind «certificate», saved as a draft, then signed. Signing puts the doctor's signature and the
 * clinic's seal — PNG files uploaded to the MIS — on the document and shows it to the patient.
 * Rules:
 * - only the doctor of this visit, only in the branches of their access (loadOwnVisit);
 * - a cancelled visit gets no new documents;
 * - a signed document never changes;
 * - nothing is stored on the gateway: documents and files live in the MIS (ТЗ 6).
 * No MyDoc method exists yet — demo clinics answer through proposed methods.
 */

export const DOCUMENT_TEMPLATE_KINDS = ["certificate"];

async function proposedFor(deps: GatewayDeps, clinicId: string): Promise<ProposedMethods> {
  const record = await deps.registry.get(clinicId);
  if (record.source !== "mock" || record.capabilities.documents === "unavailable") {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "Документы врача требуют метода API MyDoc, которого пока нет.",
    );
  }
  return new ProposedMethods(await deps.registry.client(clinicId));
}

function toDocument(d: ProposedDoctorDocument): DoctorDocument {
  return {
    id: d.id,
    appointmentId: d.journal_id,
    templateId: d.template_id,
    title: d.title,
    kind: d.kind,
    status: d.status,
    values: d.values as DoctorDocument["values"],
    updatedAt: new Date(d.updated_at * 1000).toISOString(),
    signedAt: d.signed_at ? new Date(d.signed_at * 1000).toISOString() : null,
    url: safeUrl(d.file_url),
    mode: "demo",
  };
}

function check(template: ProtocolTemplate, values: Record<string, unknown>, signed: boolean) {
  const fields = validateProtocolValues(template, values, signed ? "final" : "draft");
  if (Object.keys(fields).length) {
    throw new AppError(
      "VALIDATION",
      signed ? "Заполните обязательные поля документа." : "Проверьте поля документа.",
      { fields },
    );
  }
}

async function documentTemplate(deps: GatewayDeps, m: MembershipRecord, id: number) {
  const template = await getTemplate(deps, m, id);
  if (!DOCUMENT_TEMPLATE_KINDS.includes(template.kind)) {
    throw new AppError("VALIDATION", "Этот шаблон — протокол приёма, а не документ.");
  }
  return template;
}

/** Signing needs both PNGs in the MIS; without them the doctor gets a clear message. */
async function requireSignature(proposed: ProposedMethods, m: MembershipRecord) {
  const sig = await proposed.signature(doctorId(m));
  if (!safeUrl(sig.signature_url) || !safeUrl(sig.stamp_url)) {
    throw new AppError(
      "CONFLICT",
      "Подпись или печать не загружены в МИС. Загрузите PNG в десктопе MyDoc и подпишите снова.",
    );
  }
}

export async function visitDocuments(
  deps: GatewayDeps,
  m: MembershipRecord,
  appointmentId: number,
): Promise<VisitDocumentsResponse> {
  await loadOwnVisit(deps, m, appointmentId);
  const proposed = await proposedFor(deps, m.clinicId);
  const [docs, sig] = await Promise.all([
    proposed.visitDocuments(appointmentId),
    proposed.signature(doctorId(m)),
  ]);
  return {
    documents: docs.map(toDocument),
    signature: { signatureUrl: safeUrl(sig.signature_url), stampUrl: safeUrl(sig.stamp_url) },
    mode: "demo",
  };
}

export async function createDocument(
  deps: GatewayDeps,
  auth: AuthContext,
  m: MembershipRecord,
  appointmentId: number,
  body: CreateDocumentBody,
): Promise<DoctorDocument> {
  const row = await loadOwnVisit(deps, m, appointmentId);
  if (statusOf(row) === "cancelled") throw new AppError("APPOINTMENT_CANCELLED");
  const template = await documentTemplate(deps, m, body.templateId);
  const signed = body.status === "signed";
  check(template, body.values, signed);
  const proposed = await proposedFor(deps, m.clinicId);
  if (signed) await requireSignature(proposed, m);
  const saved = await proposed.createDocument(appointmentId, {
    template_id: template.id,
    author_id: doctorId(m),
    values: body.values,
    status: body.status,
    client_ref: body.clientRef,
  });
  await audit(deps, auth, signed ? "document.sign" : "document.draft", {
    clinicId: m.clinicId,
    entity: "document",
    entityId: saved.id,
  });
  if (saved.status === "signed") await notifyResults(deps, m.clinicId, row);
  return toDocument(saved);
}

export async function updateDocument(
  deps: GatewayDeps,
  auth: AuthContext,
  m: MembershipRecord,
  appointmentId: number,
  documentId: number,
  body: UpdateDocumentBody,
): Promise<DoctorDocument> {
  const row = await loadOwnVisit(deps, m, appointmentId);
  const proposed = await proposedFor(deps, m.clinicId);
  const existing = (await proposed.visitDocuments(appointmentId)).find(
    (d) => d.id === documentId && d.author_id === doctorId(m),
  );
  if (!existing) throw new AppError("NOT_FOUND", "Документ не найден.");
  if (existing.status === "signed") {
    throw new AppError("CONFLICT", "Подписанный документ нельзя изменить.");
  }
  const template = await documentTemplate(deps, m, existing.template_id);
  const signed = body.status === "signed";
  check(template, body.values, signed);
  if (signed) await requireSignature(proposed, m);
  try {
    const saved = await proposed.updateDocument(documentId, {
      author_id: doctorId(m),
      values: body.values,
      status: body.status,
    });
    await audit(deps, auth, signed ? "document.sign" : "document.draft", {
      clinicId: m.clinicId,
      entity: "document",
      entityId: documentId,
    });
    if (saved.status === "signed") await notifyResults(deps, m.clinicId, row);
    return toDocument(saved);
  } catch (error) {
    // Signed in the meantime (another device or the desktop): the doctor sees it, not a 500.
    if (isMyDocError(error) && /подписан/i.test(error.message)) {
      throw new AppError("CONFLICT", "Подписанный документ нельзя изменить.");
    }
    throw error;
  }
}
