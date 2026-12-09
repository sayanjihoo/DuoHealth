/**
 * "Демо-МИС (заглушка)": a read-only page that shows what reached the mock, so the demo can prove
 * that changes made in the app landed "in the MIS" while no real MyDoc access is available.
 */
import type { FastifyInstance } from "fastify";
import { formatMyDocDateTime, secondsToHHMM, todayInMyDoc } from "@mydoc/shared";
import type { MockStore, Subscriber } from "../store";

const esc = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const OPS: Record<number, string> = { 14: "создание", 15: "изменение", 16: "удаление" };
const STATUSES: Record<number, string> = {
  1: "ожидание",
  2: "пришёл",
  3: "не пришёл",
  4: "подтвердил",
  5: "предоплата",
};

function shortName(fio: string | undefined): string {
  if (!fio) return "—";
  const [last, first] = fio.split(" ");
  return first ? `${last} ${first[0]}.` : (last ?? "—");
}

function section(s: Subscriber): string {
  const today = todayInMyDoc();
  const patient = (id: number) => shortName(s.patients.find((p) => p.id === id)?.fio);
  const doctor = (id: number) => shortName(s.users.find((u) => u.id === id)?.fullname);
  const service = (id: number) => s.services.find((x) => x.id === id)?.name ?? id;
  const branch = (id: number) => s.branches.find((b) => b.id === id)?.short_name ?? id;

  const recent = [...s.journal]
    .filter((r) => r.day >= today)
    .sort((a, b) => b.last_update - a.last_update)
    .slice(0, 12);
  const log = [...s.dataLog].sort((a, b) => b.id - a.id).slice(0, 12);
  const protocols = [...s.protocols.values()]
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, 8);

  return `<section>
  <h2>${esc(s.name)}</h2>
  <h3>Журнал записей — последние изменения</h3>
  <table><tr><th>ID</th><th>Дата</th><th>Время</th><th>Филиал</th><th>Врач</th><th>Пациент</th><th>Услуга</th><th>Статус</th><th>Источник</th></tr>
  ${recent
    .map(
      (
        r,
      ) => `<tr class="${r.rec_status ? "" : "deleted"}"><td>${r.id}</td><td>${esc(r.day)}</td><td>${secondsToHHMM(r.from)}–${secondsToHHMM(r.to)}</td>
      <td>${esc(branch(r.branch_id))}</td><td>${esc(doctor(r.master_id))}</td><td>${esc(patient(r.patient_id))}</td>
      <td>${esc(r.services.map((x) => service(x.service_id)).join(", "))}</td>
      <td>${r.rec_status ? esc(STATUSES[r.status] ?? r.status) : "отменена"}</td><td>${esc(r.reg_from)}</td></tr>`,
    )
    .join("")}
  </table>
  <h3>Лента изменений (journaldatalog)</h3>
  <table><tr><th>ID</th><th>Когда</th><th>Запись</th><th>Операция</th></tr>
  ${log
    .map(
      (
        e,
      ) => `<tr><td>${e.id}</td><td>${esc(formatMyDocDateTime(new Date(e.operation_date * 1000)))}</td>
      <td>${e.jr_id}</td><td>${e.operation_type} — ${esc(OPS[e.operation_type] ?? "")}</td></tr>`,
    )
    .join("")}
  </table>
  <h3>Протоколы, сохранённые через /x-proposed</h3>
  ${
    protocols.length
      ? `<table><tr><th>Запись</th><th>Шаблон</th><th>Статус</th><th>Сохранён</th></tr>${protocols
          .map(
            (
              p,
            ) => `<tr><td>${p.journal_id}</td><td>${esc(s.templates.find((t) => t.id === p.template_id)?.name)}</td>
            <td>${p.status === "final" ? "итоговый" : "черновик"}</td><td>${esc(formatMyDocDateTime(new Date(p.updated_at * 1000)))}</td></tr>`,
          )
          .join("")}</table>`
      : "<p>Пока нет.</p>"
  }
</section>`;
}

export function registerDemoMisRoutes(app: FastifyInstance, store: MockStore): void {
  app.get("/demo-mis", async (_req, reply) => {
    reply.type("text/html; charset=utf-8");
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="5">
<title>Демо-МИС (заглушка)</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;padding:16px 20px;background:#f6f7f9;color:#1c2430}
.banner{background:#fff3cd;border:2px solid #e0a800;border-radius:12px;padding:14px 18px;margin-bottom:16px}
.banner h1{margin:0 0 4px;font-size:22px}
section{background:#fff;border-radius:12px;padding:12px 18px;margin-bottom:16px;box-shadow:0 1px 3px #0001}
table{border-collapse:collapse;width:100%;font-size:13px;margin-bottom:8px}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e8ebef}
th{color:#5b6675;font-weight:600}
tr.deleted td{color:#9aa3ae;text-decoration:line-through}
</style></head><body>
<div class="banner"><h1>ДЕМО-МИС — ЗАГЛУШКА, НЕ MyDoc</h1>
Данные вымышленные. Страница показывает, что изменения из мобильного приложения дошли до мока API MyDoc.
Обновляется каждые 5 секунд.</div>
${store.subscribers.map(section).join("")}
</body></html>`;
  });

  app.get("/demo-checks/:sub/:token", async (req, reply) => {
    const { sub, token } = req.params as { sub: string; token: string };
    const s = store.subscribers.find((x) => x.key === sub);
    const check = s?.checks.find((c) => c.token === token);
    if (!s || !check) return reply.code(404).send("Чек не найден");
    reply.type("text/html; charset=utf-8");
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Демо-чек</title></head><body style="font-family:monospace;max-width:360px;margin:24px auto">
<h2>ДЕМО-ЧЕК (не фискальный)</h2><p>${esc(s.name)}</p><p>Чек № ${esc(check.number)}</p>
<p>Сумма: ${esc(check.money)} ₸</p><p>Данные вымышленные.</p></body></html>`;
  });
}
