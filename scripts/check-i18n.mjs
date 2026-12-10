#!/usr/bin/env node
// Kazakh interface (team decision, docs/questions.md §3): every Russian text of the app goes
// through tr()/N_() and has a Kazakh version in apps/mobile/src/i18n/kkDict.ts. Fails when
//  - a text passed to tr()/N_() has no Kazakh version, or
//  - a Russian string is left outside tr()/N_() (it would stay Russian in the Kazakh interface).
// Data from the clinic's MIS is not in the code, so it is not checked. Texts the gateway sends and
// the app shows through tr() (inbox lines, notification settings) live in SERVER_TEXTS: every
// Russian string there needs a Kazakh version too. `--list` prints the missing texts as a
// ready-to-fill object.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../apps/mobile/src", import.meta.url));
const SERVER_TEXTS = [fileURLToPath(new URL("../packages/shared/src/texts.ts", import.meta.url))];
const CYR = /[А-Яа-яЁё]/;
/** Not interface text: demo people's names, comments-only files, the dictionaries themselves. */
const SKIP = [/\/i18n\//, /\.test\.tsx?$/];
const ALLOWED = new Set([
  "Серикова Динара",
  "Петров Алексей",
  "Нурланов Ерлан",
  "Ахметова Айгерим",
  "Ким Елена",
]);

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

function dictKeys() {
  const file = join(root, "i18n/kkDict.ts");
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const keys = new Set();
  const visit = (n) => {
    if (ts.isPropertyAssignment(n) && (ts.isStringLiteral(n.name) || ts.isIdentifier(n.name))) {
      keys.add(n.name.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return keys;
}

const known = dictKeys();
const missing = new Set();
const loose = [];
for (const file of SERVER_TEXTS) {
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const visit = (n) => {
    if (ts.isStringLiteralLike(n) && CYR.test(n.text) && !known.has(n.text)) missing.add(n.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
for (const file of walk(root).filter((f) => /\.tsx?$/.test(f) && !SKIP.some((r) => r.test(f)))) {
  const text = readFileSync(file, "utf8");
  if (!CYR.test(text)) continue;
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const where = (n) =>
    `${relative(root, file)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  /** `// i18n-skip` before a statement: data in both languages (calendar words), not UI text. */
  const skipped = (n) => {
    for (let p = n; p && p !== sf; p = p.parent) {
      const ranges = ts.getLeadingCommentRanges(text, p.getFullStart()) ?? [];
      if (ranges.some((r) => text.slice(r.pos, r.end).includes("i18n-skip"))) return true;
    }
    return false;
  };
  const visit = (n) => {
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      ["tr", "N_"].includes(n.expression.text)
    ) {
      const [first, ...rest] = n.arguments;
      if (first && ts.isStringLiteralLike(first)) {
        if (CYR.test(first.text) && !known.has(first.text)) missing.add(first.text);
      }
      rest.forEach(visit);
      return;
    }
    const literal = ts.isStringLiteralLike(n)
      ? n.text
      : n.kind === ts.SyntaxKind.JsxText
        ? n.text.trim()
        : null;
    const template = ts.isTemplateExpression(n)
      ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join("")
      : null;
    const value = literal ?? template;
    if (value !== null && CYR.test(value) && !ALLOWED.has(value) && !skipped(n)) {
      const p = n.parent;
      const isKey = p && ts.isPropertyAssignment(p) && p.name === n;
      if (!isKey) loose.push(`${where(n)}  ${value.slice(0, 70)}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

if (process.argv.includes("--list")) {
  for (const m of [...missing].sort()) console.log(`  ${JSON.stringify(m)}: "",`);
  process.exit(0);
}
if (missing.size || loose.length) {
  if (missing.size) {
    console.error(`i18n: ${missing.size} text(s) without Kazakh (apps/mobile/src/i18n/kkDict.ts):`);
    for (const m of missing) console.error(`  ${m}`);
  }
  if (loose.length) {
    console.error(`i18n: ${loose.length} Russian string(s) outside tr()/N_():`);
    for (const l of loose) console.error(`  ${l}`);
  }
  process.exit(1);
}
console.log(`i18n: ${known.size} Kazakh texts, all interface texts covered`);
