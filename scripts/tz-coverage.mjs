#!/usr/bin/env node
// Recomputes the summary block of docs/tz-coverage.md from the status column,
// so the percentage shown to the jury always matches the table.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../docs/tz-coverage.md", import.meta.url));
const text = readFileSync(file, "utf8");

const STATUSES = {
  live: "✅",
  demo: "🟡",
  partial: "🟠",
  todo: "⬜",
  excluded: "➖",
};

const counts = { live: 0, demo: 0, partial: 0, todo: 0, excluded: 0 };
for (const line of text.split("\n")) {
  if (!line.startsWith("| ") || line.startsWith("| Пункт") || line.startsWith("| ---")) continue;
  const status = line.split("|")[3]?.trim() ?? "";
  const key = Object.entries(STATUSES).find(([, mark]) => status.startsWith(mark))?.[0];
  if (key) counts[key] += 1;
}

const counted = counts.live + counts.demo + counts.partial + counts.todo;
const pct = (n) => (counted === 0 ? 0 : Math.round((n / counted) * 100));
const implemented = pct(counts.live + counts.demo + counts.partial / 2);
const live = pct(counts.live);
const date = new Date().toLocaleString("ru-RU", { timeZone: "Asia/Almaty" });

const summary = [
  "<!-- coverage:start -->",
  `**Покрытие по оценке команды: ${implemented}%** · статус live: ${live}% · пунктов в расчёте: ${counted}`,
  "",
  `✅ live: ${counts.live} · 🟡 demo: ${counts.demo} · 🟠 частично: ${counts.partial} · ⬜ нет: ${counts.todo} · ➖ не требуется: ${counts.excluded} · пересчитано ${date} (Алматы)`,
  "<!-- coverage:end -->",
].join("\n");

const updated = text.replace(/<!-- coverage:start -->[\s\S]*<!-- coverage:end -->/, summary);
writeFileSync(file, updated);
console.log(summary);
