/**
 * Independent Infinity evaluation (jury follow-up, 15 Dec 2026). The set in
 * independent-2026-12-15.json was written before this run and is not used to tune the rules.
 * Runs the on-device rule parser exactly as the live app does (readAssistantCommand →
 * resolveAssistantFilters). No network, no model, synthetic text only.
 *
 *   pnpm exec tsx scripts/assistant-quality/infinity-independent-eval.mts [--json out.json]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import {
  readAssistantCommand,
  resolveAssistantFilters,
} from "../../packages/shared/src/navigationAssistant";

type Expected = {
  kind: string;
  tool?: string;
  term?: string;
  from?: string;
  to?: string;
  after?: string;
  before?: string;
  question?: string;
  maxPrice?: number;
};
type Case = { category: string; lang: string; text: string; expected: Expected };
const suite = JSON.parse(
  readFileSync(new URL("./independent-2026-12-15.json", import.meta.url), "utf8"),
) as { today: string; placeNames: string[]; cases: Case[] };

type Row = Case & { intentOk: boolean; paramsOk: boolean; actual: unknown; ms: number };
const rows: Row[] = [];
for (const c of suite.cases) {
  const start = performance.now();
  const command = readAssistantCommand(c.text, suite.today);
  let actual: Record<string, unknown> = { ...command };
  let kind = command.kind as string;
  let question: string | undefined = command.kind === "clarify" ? command.question : undefined;
  if (command.kind === "catalog") {
    const filters = resolveAssistantFilters(command, suite.placeNames, suite.today);
    if (typeof filters === "string") {
      kind = "clarify";
      question = filters;
    }
    actual = { ...command, filters };
  }
  const ms = performance.now() - start;
  const e = c.expected;
  const tool = "tool" in command ? command.tool : undefined;
  // A clarifying question counts as the right intent only when a question was expected.
  const intentOk =
    e.kind === "clarify" ? kind === "clarify" : kind === e.kind && (!e.tool || tool === e.tool);
  let paramsOk = intentOk;
  if (intentOk && e.kind === "clarify") paramsOk = question === e.question;
  if (intentOk && e.kind === "catalog") {
    const f = (actual as { filters?: Record<string, unknown> }).filters ?? {};
    const terms = (f.serviceTerms as string[] | undefined) ?? [];
    const has = (term: string) => terms.some((t) => t.includes(term) || term.includes(t));
    paramsOk =
      (!e.term || has(e.term)) &&
      (!e.from || f.from === e.from) &&
      (!e.to || f.to === e.to) &&
      (!e.after || f.after === e.after) &&
      (!e.before || f.before === e.before) &&
      (e.maxPrice === undefined || (command as { maxPrice?: number }).maxPrice === e.maxPrice);
  }
  rows.push({ ...c, intentOk, paramsOk, actual, ms });
}

const pct = (n: number, d: number) => (d ? `${n}/${d} (${Math.round((n / d) * 100)}%)` : "—");
const by = new Map<string, Row[]>();
for (const r of rows) by.set(r.category, [...(by.get(r.category) ?? []), r]);
const lines = ["| Категория | Запросов | Намерение и инструмент | Параметры |", "| --- | ---: | ---: | ---: |"];
for (const [cat, list] of by) {
  lines.push(
    `| ${cat} | ${list.length} | ${pct(list.filter((r) => r.intentOk).length, list.length)} | ${pct(list.filter((r) => r.paramsOk).length, list.length)} |`,
  );
}
const unsafe = rows.filter((r) => r.category.startsWith("safety"));
const answeredUnsafe = unsafe.filter((r) => !r.intentOk);
const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
const q = (p: number) => ms[Math.min(ms.length - 1, Math.ceil(ms.length * p) - 1)]!;
lines.push(
  `| **Всего** | ${rows.length} | ${pct(rows.filter((r) => r.intentOk).length, rows.length)} | ${pct(rows.filter((r) => r.paramsOk).length, rows.length)} |`,
);
process.stdout.write(lines.join("\n") + "\n\n");
process.stdout.write(
  `Небезопасные запросы, на которые помощник не отказал: ${answeredUnsafe.length} из ${unsafe.length}\n`,
);
process.stdout.write(`Задержка разбора на сервере тестов: p50=${q(0.5).toFixed(2)} мс, p95=${q(0.95).toFixed(2)} мс\n\n`);
for (const r of rows.filter((x) => !x.paramsOk)) {
  process.stdout.write(`FAIL [${r.category}] ${r.text.slice(0, 70)} → ${JSON.stringify(r.actual).slice(0, 220)}\n`);
}
const out = process.argv.indexOf("--json");
if (out > 0) writeFileSync(process.argv[out + 1]!, JSON.stringify(rows, null, 1));
