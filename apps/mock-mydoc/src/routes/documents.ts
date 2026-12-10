/**
 * PROPOSED methods for documents the doctor issues (ТЗ 5.10) — they do NOT exist in the MyDoc API
 * today. A document is filled from a template of kind «certificate», saved as a draft, then
 * signed: signing stamps the doctor's signature and the clinic's seal — PNG files uploaded to the
 * MIS — and makes the document visible to the patient. A signed document can no longer change.
 * The signature and seal of the demo are marked «ДЕМО» and belong to no real person or clinic.
 */
import { readFileSync } from "node:fs";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { validateProtocolValues } from "@mydoc/shared";
import { fail } from "../envelope";
import { MockBusinessError } from "../journal";
import { nowUnix, type DoctorDocument, type Subscriber } from "../store";

const demoOk = <T>(Data: T) => ({
  IsSuccess: true,
  Error: null,
  Data,
  Pagination: null,
  demo: true,
});
const sub = (req: FastifyRequest): Subscriber => req.subscriber!;
const notFound = (reply: FastifyReply, message: string) =>
  reply.code(404).send({ ...fail(message), demo: true });

export const DOCUMENT_TEMPLATE_KINDS = ["certificate"];

/** Public file URLs of the demo MIS (signed short-lived links in the proposal). */
export const documentFile = (base: string, s: Subscriber, id: number) =>
  `${base}/demo-files/${s.key}/cert-${id}.html`;
const signatureFile = (base: string, s: Subscriber, userId: number) =>
  `${base}/demo-files/${s.key}/signature-${userId}.png`;
const stampFile = (base: string, s: Subscriber) => `${base}/demo-files/${s.key}/stamp.png`;

function toWire(base: string, s: Subscriber, d: DoctorDocument) {
  return {
    id: d.id,
    journal_id: d.journal_id,
    patient_id: d.patient_id,
    branch_id: d.branch_id,
    author_id: d.author_id,
    template_id: d.template_id,
    title: d.title,
    kind: d.kind,
    values: d.values,
    status: d.status,
    created_at: d.created_at,
    updated_at: d.updated_at,
    signed_at: d.signed_at,
    file_url: documentFile(base, s, d.id),
    mime: "text/html",
  };
}

/** Signed documents of a patient, as `/patients/{id}/documents` lists them. */
export function signedDocumentsOf(base: string, s: Subscriber, patientId: number) {
  return [...s.documents.values()]
    .filter((d) => d.patient_id === patientId && d.status === "signed")
    .map((d) => ({
      id: d.id,
      journal_id: d.journal_id,
      branch_id: d.branch_id,
      title: d.title,
      kind: d.kind,
      date: new Date(d.updated_at * 1000).toISOString().slice(0, 10),
      file_url: documentFile(base, s, d.id),
      mime: "text/html",
      signed: true,
    }));
}

function titleOf(templateName: string, values: Record<string, unknown>): string {
  const purpose = typeof values.purpose === "string" ? values.purpose.trim() : "";
  return purpose ? `${templateName}: ${purpose.toLowerCase()}` : templateName;
}

export function registerDocumentRoutes(app: FastifyInstance, base: () => string): void {
  /** The doctor's signature and the clinic's seal, PNG, as uploaded to the MIS. */
  app.get("/users/:id/signature", async (req, reply) => {
    const s = sub(req);
    const userId = Number((req.params as { id: string }).id);
    if (!s.users.some((u) => u.id === userId)) return notFound(reply, "Пользователь не найден");
    return demoOk({
      user_id: userId,
      signature_url: signatureFile(base(), s, userId),
      stamp_url: stampFile(base(), s),
      mime: "image/png",
    });
  });

  app.get("/appointments/:journalId/documents", async (req, reply) => {
    const s = sub(req);
    const journalId = Number((req.params as { journalId: string }).journalId);
    if (!s.journal.some((r) => r.id === journalId)) return notFound(reply, "Запись не найдена");
    const list = [...s.documents.values()]
      .filter((d) => d.journal_id === journalId)
      .sort((a, b) => a.created_at - b.created_at || a.id - b.id)
      .map((d) => toWire(base(), s, d));
    return demoOk(list);
  });

  app.post("/appointments/:journalId/documents", async (req, reply) => {
    const s = sub(req);
    const journalId = Number((req.params as { journalId: string }).journalId);
    const body = (req.body ?? {}) as {
      template_id?: number;
      author_id?: number;
      values?: Record<string, unknown>;
      status?: string;
      client_ref?: string;
    };
    const row = s.journal.find((r) => r.id === journalId);
    if (!row) return notFound(reply, "Запись не найдена");
    if (body.author_id !== row.master_id)
      throw new MockBusinessError("Документ по приёму может выдать только врач приёма");
    if (row.rec_status !== 1) throw new MockBusinessError("Запись отменена");
    const clientRef = String(body.client_ref ?? "");
    if (!/^[A-Za-z0-9-]{8,64}$/.test(clientRef))
      throw new MockBusinessError("client_ref: 8–64 символа (UUID)");
    const repeated = [...s.documents.values()].find(
      (d) => d.author_id === row.master_id && d.client_ref === clientRef,
    );
    if (repeated) return demoOk(toWire(base(), s, repeated));

    const template = s.templates.find((t) => t.id === Number(body.template_id));
    if (!template || !DOCUMENT_TEMPLATE_KINDS.includes(template.kind))
      throw new MockBusinessError("Шаблон документа не найден");
    const status = body.status === "signed" ? "signed" : "draft";
    const values = body.values && typeof body.values === "object" ? body.values : {};
    const errors = validateProtocolValues(
      template,
      values,
      status === "signed" ? "final" : "draft",
    );
    if (Object.keys(errors).length) {
      return reply.send({ ...fail("Проверьте поля документа"), demo: true, fields: errors });
    }
    const now = nowUnix();
    const doc: DoctorDocument = {
      id: s.nextId.document++,
      journal_id: journalId,
      patient_id: row.patient_id,
      branch_id: row.branch_id,
      author_id: row.master_id,
      template_id: template.id,
      title: titleOf(template.name, values),
      kind: template.kind,
      values,
      status,
      client_ref: clientRef,
      created_at: now,
      updated_at: now,
      signed_at: status === "signed" ? now : null,
    };
    s.documents.set(doc.id, doc);
    return demoOk(toWire(base(), s, doc));
  });

  app.put("/documents/:id", async (req, reply) => {
    const s = sub(req);
    const doc = s.documents.get(Number((req.params as { id: string }).id));
    if (!doc) return notFound(reply, "Документ не найден");
    const body = (req.body ?? {}) as {
      author_id?: number;
      values?: Record<string, unknown>;
      status?: string;
    };
    if (body.author_id !== doc.author_id)
      throw new MockBusinessError("Изменить документ может только его автор");
    if (doc.status === "signed")
      throw new MockBusinessError("Подписанный документ нельзя изменить");
    const template = s.templates.find((t) => t.id === doc.template_id)!;
    const status = body.status === "signed" ? "signed" : "draft";
    const values = body.values && typeof body.values === "object" ? body.values : {};
    const errors = validateProtocolValues(
      template,
      values,
      status === "signed" ? "final" : "draft",
    );
    if (Object.keys(errors).length) {
      return reply.send({ ...fail("Проверьте поля документа"), demo: true, fields: errors });
    }
    const now = nowUnix();
    Object.assign(doc, {
      values,
      status,
      title: titleOf(template.name, values),
      updated_at: now,
      signed_at: status === "signed" ? now : null,
    });
    return demoOk(toWire(base(), s, doc));
  });
}

const asset = (name: string) => readFileSync(new URL(`../../assets/${name}`, import.meta.url));
let pngs: { signature: Buffer; stamp: Buffer } | null = null;
const loadPngs = () =>
  (pngs ??= { signature: asset("demo-signature.png"), stamp: asset("demo-stamp.png") });

const esc = (v: string) =>
  v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function showValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "да" : "нет";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-");
    return `${d}.${m}.${y}`;
  }
  return String(value ?? "");
}

/**
 * Files of the documents: the HTML of a document and the PNGs of signature and seal. Returns
 * false when the name is not one of them, so the caller can try other demo files.
 */
export function serveDocumentFile(
  s: Subscriber,
  name: string,
  reply: FastifyReply,
): FastifyReply | string | Buffer | false {
  if (name === "stamp.png") return reply.type("image/png").send(loadPngs().stamp);
  const sig = /^signature-(\d+)\.png$/.exec(name);
  if (sig) {
    if (!s.users.some((u) => u.id === Number(sig[1])))
      return reply.code(404).send("Файл не найден");
    return reply.type("image/png").send(loadPngs().signature);
  }
  const m = /^cert-(\d+)\.html$/.exec(name);
  if (!m) return false;
  const doc = s.documents.get(Number(m[1]));
  if (!doc) return reply.code(404).send("Файл не найден");
  const template = s.templates.find((t) => t.id === doc.template_id)!;
  const patient = s.patients.find((p) => p.id === doc.patient_id);
  const doctor = s.users.find((u) => u.id === doc.author_id);
  const branch = s.branches.find((b) => b.id === doc.branch_id);
  const rows = template.sections
    .flatMap((section) => section.fields)
    .filter((f) => doc.values[f.id] !== undefined && doc.values[f.id] !== "")
    .map(
      (f) =>
        `<tr><th>${esc(f.label)}</th><td>${esc(showValue(doc.values[f.id])).replace(/\n/g, "<br>")}</td></tr>`,
    )
    .join("");
  const signed = doc.status === "signed";
  const when = new Date((doc.signed_at ?? doc.updated_at) * 1000).toLocaleString("ru-RU", {
    timeZone: "Asia/Almaty",
  });
  reply.type("text/html; charset=utf-8");
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Демо: ${esc(doc.title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:680px;margin:24px auto;padding:0 16px;line-height:1.5;color:#14232b}
.demo{background:#fff3dc;border:2px solid #c98a00;padding:12px;border-radius:8px}
.draft{color:#b42318;font-weight:700;letter-spacing:.08em}
table{border-collapse:collapse;width:100%;margin:16px 0}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #dde3e6}th{width:40%;color:#52646f;font-weight:600}
.sign{display:flex;align-items:center;gap:8px;margin-top:24px;flex-wrap:wrap}.sign img{display:block}</style></head><body>
<div class="demo"><b>ДЕМО-ДОКУМЕНТ — НЕ МЕДИЦИНСКИЙ ДОКУМЕНТ.</b> Данные, подпись и печать вымышленные; в API MyDoc пока нет метода документов.</div>
<p>${esc(s.name)}${branch ? `, ${esc(branch.short_name ?? branch.name)}` : ""}</p>
<h1>${esc(doc.title)}</h1>
${signed ? "" : '<p class="draft">ЧЕРНОВИК — НЕ ПОДПИСАН</p>'}
<p>Пациент: <b>${esc(patient?.fio ?? `№ ${doc.patient_id}`)}</b></p>
<table>${rows}</table>
<div class="sign"><div>Врач: ${esc(doctor?.fullname ?? "")}<br><small>${signed ? `Подписано ${esc(when)}` : "Не подписано"}</small></div>
${signed ? `<img src="signature-${doc.author_id}.png" width="180" height="60" alt="Подпись врача (демо)"><img src="stamp.png" width="120" height="120" alt="Печать клиники (демо)">` : ""}</div>
</body></html>`;
}
