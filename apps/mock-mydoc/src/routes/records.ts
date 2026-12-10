/**
 * PROPOSED methods for documents, lab results, study media and bonuses (ТЗ 4.6–4.9, 6) — they
 * do NOT exist in the MyDoc API today. The demo data is derived from the patient's past visits
 * in the journal, so it always matches the visits the app shows. Files are demo pages marked
 * «ДЕМО» (no real medical documents, no real values).
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { todayInMyDoc } from "@mydoc/shared";
import type { MockStore, Subscriber } from "../store";
import { serveDocumentFile, signedDocumentsOf } from "./documents";
import type { JournalRow } from "../store";

const demoOk = <T>(Data: T) => ({
  IsSuccess: true,
  Error: null,
  Data,
  Pagination: null,
  demo: true,
});

type Kind = "consultation" | "ultrasound" | "lab";

function kindOf(s: Subscriber, row: JournalRow): Kind {
  const names = row.services
    .map((x) => s.services.find((svc) => svc.id === x.service_id)?.name ?? "")
    .join(" ")
    .toLowerCase();
  if (names.includes("узи")) return "ultrasound";
  if (names.includes("анализ")) return "lab";
  return "consultation";
}

/** Past visits that took place (status 2) — the source of every demo record. */
function pastVisits(s: Subscriber, patientId: number): JournalRow[] {
  const today = todayInMyDoc();
  return s.journal
    .filter(
      (r) => r.patient_id === patientId && r.rec_status === 1 && r.status === 2 && r.day < today,
    )
    .sort((a, b) => b.day.localeCompare(a.day));
}

const serviceName = (s: Subscriber, row: JournalRow) =>
  s.services.find((x) => x.id === row.services[0]?.service_id)?.name ?? "Приём";

export function registerRecordsRoutes(app: FastifyInstance, base: () => string): void {
  const sub = (req: FastifyRequest): Subscriber => req.subscriber!;
  const pid = (req: FastifyRequest) => Number((req.params as { id: string }).id);
  const file = (s: Subscriber, name: string) => `${base()}/demo-files/${s.key}/${name}`;

  app.get("/patients/:id/documents", async (req) => {
    const s = sub(req);
    const docs = pastVisits(s, pid(req)).flatMap((r) => {
      const kind = kindOf(s, r);
      const list = [
        {
          id: r.id * 10 + 1,
          journal_id: r.id,
          branch_id: r.branch_id,
          title:
            kind === "lab"
              ? "Направление на анализ"
              : `Консультативное заключение: ${serviceName(s, r)}`,
          kind: kind === "lab" ? "referral" : "conclusion",
          date: r.day,
          file_url: file(s, `doc-${r.id * 10 + 1}.html`),
          mime: "text/html",
          signed: kind !== "lab",
        },
      ];
      return list;
    });
    // Documents the doctors signed at visits (ТЗ 5.10) — drafts never reach the patient.
    return demoOk([...docs, ...signedDocumentsOf(base(), s, pid(req))]);
  });

  app.get("/patients/:id/lab-results", async (req) => {
    const s = sub(req);
    const labs = pastVisits(s, pid(req))
      .filter((r) => kindOf(s, r) === "lab")
      .map((r) => ({
        id: r.id * 10 + 2,
        journal_id: r.id,
        branch_id: r.branch_id,
        title: serviceName(s, r),
        date: r.day,
        status: "ready",
        items: [
          { name: "Показатель А (демо)", value: "—", unit: null, reference: "демо" },
          { name: "Показатель Б (демо)", value: "—", unit: null, reference: "демо" },
        ],
        file_url: file(s, `lab-${r.id * 10 + 2}.html`),
      }));
    return demoOk(labs);
  });

  app.get("/patients/:id/media", async (req) => {
    const s = sub(req);
    const media = pastVisits(s, pid(req))
      .filter((r) => kindOf(s, r) === "ultrasound")
      .flatMap((r) =>
        [1, 2].map((n) => ({
          id: r.id * 10 + 2 + n,
          journal_id: r.id,
          branch_id: r.branch_id,
          title: `${serviceName(s, r)} — снимок ${n}`,
          kind: "image",
          date: r.day,
          file_url: file(s, `img-${r.id * 10 + 2 + n}.svg`),
          mime: "image/svg+xml",
        })),
      );
    return demoOk(media);
  });

  app.get("/patients/:id/bonuses", async (req) => {
    const s = sub(req);
    const id = pid(req);
    const paid = s.checks.filter((c) => c.patient_id === id && c.status === 1);
    const history = paid.map((c) => ({
      date: todayInMyDoc(new Date(Number(c.time) * 1000)),
      amount: Math.round(Number(c.money) * 0.05),
      reason: `Начислено 5% за чек № ${c.number}`,
    }));
    return demoOk({
      balance: history.reduce((sum, h) => sum + h.amount, 0),
      currency: "KZT",
      rules: "Демо-правило: 5% от оплаченных услуг, 1 бонус = 1 ₸ при оплате в клинике.",
      history,
    });
  });
}

/** Demo files: an HTML «document» and an SVG «ultrasound image», both marked ДЕМО. */
export function registerDemoFiles(app: FastifyInstance, store: MockStore): void {
  app.get("/demo-files/:sub/:name", async (req, reply: FastifyReply) => {
    const { sub, name } = req.params as { sub: string; name: string };
    const s = store.subscribers.find((x) => x.key === sub);
    if (s) {
      const served = serveDocumentFile(s, name, reply);
      if (served !== false) return served;
    }
    const m = /^(doc|lab|img)-(\d+)\.(html|svg)$/.exec(name);
    if (!s || !m) return reply.code(404).send("Файл не найден");
    const id = Number(m[2]);
    const row = s.journal.find((r) => r.id === Math.floor(id / 10));
    if (!row) return reply.code(404).send("Файл не найден");
    const esc = (v: string) =>
      v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    if (m[1] === "img") {
      reply.type("image/svg+xml");
      return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
<rect width="640" height="480" fill="#0b0f12"/>
<path d="M120 420 L320 60 L520 420 Z" fill="none" stroke="#3a4650" stroke-width="2"/>
<ellipse cx="320" cy="280" rx="110" ry="70" fill="#1d262d" stroke="#56646f"/>
<text x="320" y="40" fill="#e8b84a" font-family="sans-serif" font-size="22" text-anchor="middle">ДЕМО-СНИМОК — НЕ МЕДИЦИНСКИЙ ДОКУМЕНТ</text>
<text x="320" y="460" fill="#9aa7b1" font-family="sans-serif" font-size="16" text-anchor="middle">${esc(s.name)} · ${esc(row.day)}</text>
</svg>`;
    }
    reply.type("text/html; charset=utf-8");
    const title = m[1] === "lab" ? "Результат анализа" : "Медицинский документ";
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Демо: ${title}</title></head><body style="font-family:system-ui,sans-serif;max-width:640px;margin:24px auto;padding:0 16px;line-height:1.5">
<div style="background:#fff3dc;border:2px solid #c98a00;padding:12px;border-radius:8px"><b>ДЕМО-ДОКУМЕНТ — НЕ МЕДИЦИНСКИЙ ДОКУМЕНТ.</b> Данные вымышленные; в API MyDoc пока нет метода документов.</div>
<h1>${title}</h1><p>${esc(s.name)} · приём ${esc(row.day)}</p>
<p>Здесь будет файл, загруженный в МИС MyDoc (PDF, изображение), — по подписанной ссылке с ограниченным сроком.</p>
</body></html>`;
  });
}
