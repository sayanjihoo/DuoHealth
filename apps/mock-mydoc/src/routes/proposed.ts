/**
 * PROPOSED methods — they do NOT exist in the MyDoc API today. They implement the contract from
 * docs/openapi-proposed.yaml so the app can show "ready to connect" flows, and every response
 * carries `"demo": true`. Saving a protocol also upserts a /patient-seeing record, so the result
 * is visible through the documented read method.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { formatMyDocDateTime, isMyDocDate } from "@mydoc/shared";
import type { MyDocPatientSeeing } from "@mydoc/mydoc-client";
import { fail } from "../envelope";
import { MockBusinessError } from "../journal";
import { nowUnix, type ProtocolTemplate, type SavedProtocol, type Subscriber } from "../store";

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

type Values = Record<string, unknown>;

/** Checks values against the template: types, options and (for final) required fields. */
export function validateProtocolValues(
  template: ProtocolTemplate,
  values: Values,
  status: "draft" | "final",
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const section of template.sections) {
    for (const field of section.fields) {
      const value = values[field.id];
      const empty =
        value === undefined ||
        value === null ||
        value === "" ||
        (Array.isArray(value) && value.length === 0);
      if (empty) {
        if (status === "final" && field.required && field.type !== "checkbox")
          errors[field.id] = "Обязательное поле";
        continue;
      }
      switch (field.type) {
        case "text":
        case "textarea":
          if (typeof value !== "string" || value.length > 5000)
            errors[field.id] = "Текст до 5000 символов";
          break;
        case "number":
          if (typeof value !== "number" || !Number.isFinite(value))
            errors[field.id] = "Нужно число";
          break;
        case "checkbox":
          if (typeof value !== "boolean") errors[field.id] = "Нужно да/нет";
          break;
        case "date":
          if (typeof value !== "string" || !isMyDocDate(value))
            errors[field.id] = "Дата в формате ГГГГ-ММ-ДД";
          break;
        case "select":
          if (typeof value !== "string" || !field.options?.includes(value))
            errors[field.id] = "Выберите из списка";
          break;
        case "multiselect":
          if (
            !Array.isArray(value) ||
            !value.every((v) => typeof v === "string" && field.options?.includes(v))
          ) {
            errors[field.id] = "Выберите из списка";
          }
          break;
      }
    }
  }
  return errors;
}

function renderValue(value: unknown, unit?: string): string {
  if (typeof value === "boolean") return value ? "да" : "нет";
  if (Array.isArray(value)) return value.join(", ");
  return unit ? `${String(value)} ${unit}` : String(value);
}

function upsertSeeing(s: Subscriber, saved: SavedProtocol, template: ProtocolTemplate): void {
  const row = s.journal.find((r) => r.id === saved.journal_id)!;
  const details = template.sections
    .map((section, i) => ({
      detail_id: saved.seeing_id * 10 + i,
      group_num: i + 1,
      group_name: section.title,
      data: section.fields
        .filter(
          (f) =>
            saved.values[f.id] !== undefined &&
            saved.values[f.id] !== "" &&
            saved.values[f.id] !== null,
        )
        .map((f) => `${f.label}: ${renderValue(saved.values[f.id], f.unit)}`)
        .join("\n"),
    }))
    .filter((d) => d.data.length > 0);
  const record: MyDocPatientSeeing = {
    id: saved.seeing_id,
    patient_id: row.patient_id,
    user_id: saved.author_id,
    create_date: saved.updated_at,
    status: saved.status === "final" ? 1 : 0,
    token: `seeing-${s.key}-${saved.seeing_id}`,
    branch_id: row.branch_id,
    last_update_time: formatMyDocDateTime(new Date(saved.updated_at * 1000)),
    details,
  };
  const index = s.seeing.findIndex((x) => x.id === saved.seeing_id);
  if (index >= 0) s.seeing[index] = record;
  else s.seeing.push(record);
}

export function registerProposedRoutes(app: FastifyInstance): void {
  app.get("/users/:id/permissions", async (req, reply) => {
    const s = sub(req);
    const userId = Number((req.params as { id: string }).id);
    if (!s.users.some((u) => u.id === userId)) return notFound(reply, "Пользователь не найден");
    const branchIds = [
      ...new Set(s.worktime.filter((w) => w.user_id === userId).map((w) => w.branch_id)),
    ];
    return demoOk({
      user_id: userId,
      branch_ids: branchIds,
      functions: ["schedule.read", "patients.read", "protocols.write", "appointments.status"],
    });
  });

  app.get("/protocol-templates", async (req) =>
    demoOk(sub(req).templates.map(({ id, name, kind }) => ({ id, name, kind }))),
  );

  app.get("/protocol-templates/:id", async (req, reply) => {
    const template = sub(req).templates.find(
      (t) => t.id === Number((req.params as { id: string }).id),
    );
    return template ? demoOk(template) : notFound(reply, "Шаблон не найден");
  });

  app.get("/protocols/:journalId", async (req) => {
    const saved = sub(req).protocols.get(Number((req.params as { journalId: string }).journalId));
    return demoOk(saved ?? null);
  });

  app.put("/protocols/:journalId", async (req, reply) => {
    const s = sub(req);
    const journalId = Number((req.params as { journalId: string }).journalId);
    const body = (req.body ?? {}) as {
      template_id?: number;
      author_id?: number;
      values?: Values;
      status?: string;
    };
    const row = s.journal.find((r) => r.id === journalId);
    if (!row) return notFound(reply, "Запись не найдена");
    if (body.author_id !== row.master_id)
      throw new MockBusinessError("Протокол может сохранить только врач приёма");
    const template = s.templates.find((t) => t.id === Number(body.template_id));
    if (!template) throw new MockBusinessError("Шаблон не найден");
    const status = body.status === "final" ? "final" : "draft";
    const values = body.values && typeof body.values === "object" ? body.values : {};
    const errors = validateProtocolValues(template, values, status);
    if (Object.keys(errors).length) {
      return reply.send({ ...fail("Проверьте поля протокола"), demo: true, fields: errors });
    }
    const existing = s.protocols.get(journalId);
    const saved: SavedProtocol = {
      journal_id: journalId,
      template_id: template.id,
      author_id: row.master_id,
      status,
      values,
      seeing_id: existing?.seeing_id ?? s.nextId.seeing++,
      updated_at: nowUnix(),
    };
    s.protocols.set(journalId, saved);
    upsertSeeing(s, saved, template);
    return demoOk(saved);
  });
}
