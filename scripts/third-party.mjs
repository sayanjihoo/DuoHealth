#!/usr/bin/env node
// Regenerates THIRD_PARTY.md from the direct dependencies of every workspace package
// and fails if a licence is outside the allowed list (Положение п. 5.6, AGENTS.md §2.5).
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const ALLOWED = /^(MIT|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC|0BSD|MIT AND OFL-1\.1|OFL-1\.1)$/;

const workspaces = ["apps", "packages"].flatMap((dir) =>
  readdirSync(join(root, dir)).map((name) => join(root, dir, name)),
);
workspaces.unshift(root);

const deps = new Map();
for (const ws of workspaces) {
  const pkgPath = join(ws, "package.json");
  if (!existsSync(pkgPath)) continue;
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const require = createRequire(pkgPath);
  for (const [kind, list] of [
    ["runtime", pkg.dependencies ?? {}],
    ["dev", pkg.devDependencies ?? {}],
  ]) {
    for (const name of Object.keys(list)) {
      if (name.startsWith("@mydoc/")) continue;
      let meta;
      try {
        meta = JSON.parse(readFileSync(require.resolve(`${name}/package.json`), "utf8"));
      } catch {
        const dir = join(root, "node_modules", name, "package.json");
        meta = existsSync(dir)
          ? JSON.parse(readFileSync(dir, "utf8"))
          : { version: "?", license: "?" };
      }
      const license = typeof meta.license === "string" ? meta.license : (meta.license?.type ?? "?");
      const entry = deps.get(name) ?? {
        name,
        version: meta.version,
        license,
        kind,
        usedBy: new Set(),
      };
      entry.usedBy.add(pkg.name);
      if (kind === "runtime") entry.kind = "runtime";
      deps.set(name, entry);
    }
  }
}

const rows = [...deps.values()].sort((a, b) => a.name.localeCompare(b.name));
const bad = rows.filter((r) => !ALLOWED.test(r.license));

const md = [
  "# Сторонние компоненты",
  "",
  "Прямые зависимости всех пакетов монорепозитория и их лицензии (Положение, п. 5.6).",
  "Файл генерируется командой `node scripts/third-party.mjs`; разрешены только MIT, Apache-2.0, BSD, ISC, 0BSD и OFL-1.1 (шрифт).",
  "",
  "| Пакет | Версия | Лицензия | Тип | Где используется |",
  "| --- | --- | --- | --- | --- |",
  ...rows.map(
    (r) =>
      `| ${r.name} | ${r.version} | ${r.license} | ${r.kind === "runtime" ? "runtime" : "dev"} | ${[...r.usedBy].join(", ")} |`,
  ),
  "",
  "Шрифт Golos Text (Paratype) — SIL Open Font License 1.1, подключён через `@expo-google-fonts/golos-text`.",
  "",
].join("\n");

writeFileSync(join(root, "THIRD_PARTY.md"), md);
console.log(`THIRD_PARTY.md: ${rows.length} packages`);
if (bad.length) {
  console.error(
    `Licences outside the allowed list:\n${bad.map((b) => `  ${b.name}: ${b.license}`).join("\n")}`,
  );
  process.exit(1);
}
