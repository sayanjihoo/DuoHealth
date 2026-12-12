import type { DemoPatientSeeing } from "../store";
/**
 * PROPOSED methods — they do NOT exist in the MyDoc API today. They implement the contract from
 * docs/openapi-proposed.yaml so the app can show "ready to connect" flows, and every response
 * carries `"demo": true`. Saving a protocol also upserts a /patientseeing record, so the result
 * is visible through the documented read method.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  formatMyDocDateTime,
  myDocDayTimeToDate,
  secondsToHHMM,
  validateProtocolValues,
} from "@mydoc/shared";
import { fail } from "../envelope";
import { appendLog, MockBusinessError } from "../journal";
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

/** Same rules as the gateway and the app (packages/shared/src/protocol.ts). */
export { validateProtocolValues } from "@mydoc/shared";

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
  const record: DemoPatientSeeing = {
    id: saved.seeing_id,
    journal_id: row.id,
    patient_id: row.patient_id,
    user_id: saved.author_id,
    // Dated by the visit, like the seeded ones (journal.ts seeingForVisit): the protocol belongs
    // to the visit even when the doctor writes it up earlier or later in the demo.
    create_date: Math.floor(myDocDayTimeToDate(row.day, secondsToHHMM(row.to)).getTime() / 1000),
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
    if (existing?.status === "final" && status === "draft") {
      return reply.code(409).send(fail("Итоговый протокол уже опубликован."));
    }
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

  /**
   * Visit status by the doctor (ТЗ 5.6): «пришёл» / «не пришёл». The documented PATCH
   * /appointments/{id} cannot change the status, so this is a proposed method.
   */
  app.put("/appointments/:id/status", async (req, reply) => {
    const s = sub(req);
    const id = Number((req.params as { id: string }).id);
    const body = (req.body ?? {}) as { status?: number; author_id?: number };
    const row = s.journal.find((r) => r.id === id);
    if (!row) return notFound(reply, "Запись не найдена");
    if (row.rec_status !== 1) throw new MockBusinessError("Запись отменена");
    if (body.author_id !== row.master_id)
      throw new MockBusinessError("Статус может изменить только врач приёма");
    if (![1, 2, 3, 4].includes(Number(body.status))) {
      throw new MockBusinessError("status: 1 ожидание, 2 пришёл, 3 не пришёл, 4 подтвердил");
    }
    const now = nowUnix();
    row.status = Number(body.status);
    row.last_update = now;
    appendLog(s, row, 15, now, body.author_id);
    return demoOk({ id: row.id, status: row.status });
  });
}
