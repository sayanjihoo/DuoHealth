#!/usr/bin/env node
// Expo Router: groups like (patient) and (doctor) do not change the URL, so two files such as
// (patient)/inbox.tsx and (doctor)/(tabs)/inbox.tsx share "/inbox" and one of them is
// unreachable. This check fails CI when two screens resolve to the same URL.
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../apps/mobile/src/app", import.meta.url));
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const seen = new Map();
let failed = false;
for (const file of walk(root).filter((f) => f.endsWith(".tsx"))) {
  const rel = relative(root, file).replaceAll("\\", "/");
  if (rel.endsWith("_layout.tsx")) continue;
  const url =
    "/" +
    rel
      .replace(/\.tsx$/, "")
      .split("/")
      .filter((part) => !/^\(.*\)$/.test(part))
      .join("/")
      .replace(/(^|\/)index$/, "");
  if (seen.has(url)) {
    console.error(`Route clash: ${url} — ${seen.get(url)} and ${rel}`);
    failed = true;
  } else seen.set(url, rel);
}
if (failed) process.exit(1);
console.log(`routes: ${seen.size} unique`);
