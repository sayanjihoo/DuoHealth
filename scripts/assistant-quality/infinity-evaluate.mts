import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import {
  NAVIGATION_TOOLS,
  readAssistantCommand,
  resolveAssistantFilters,
  withinAssistantBudget,
} from "../../packages/shared/src/navigationAssistant";

type Example = [string, string, string, {
  term?: string;
  from?: string;
  to?: string;
  after?: string;
  afterExclusive?: boolean;
  maxPrice?: number;
  question?: string;
  empty?: boolean;
}];
const fixtures: Example[] = JSON.parse(
  readFileSync(new URL("./infinity-holdout.json", import.meta.url), "utf8"),
);
const today = "2026-12-13";
const timings: number[] = [];
let correctIntent = 0;
let passes = 0;

for (const [label, query, expected, details] of fixtures) {
  const then = performance.now();
  const command = readAssistantCommand(query, today);
  const filters = command.kind === "catalog" ? resolveAssistantFilters(command, [], today) : null;
  timings.push(performance.now() - then);
  try {
    const actual = "tool" in command ? command.tool : command.kind === "language" ? command.language : command.kind;
    assert.equal(actual, expected);
    correctIntent++;
    if (command.kind === "navigate") {
      assert.ok(Object.hasOwn(NAVIGATION_TOOLS, command.tool));
      assert.match(NAVIGATION_TOOLS[command.tool], /^\/[a-z-]+$/u);
    }
    if (command.kind === "catalog") {
      if (details.maxPrice !== undefined) assert.equal(command.maxPrice, details.maxPrice);
      if (details.question) assert.equal(filters, details.question);
      else {
        assert.ok(filters && typeof filters !== "string");
        if (details.term) assert.ok(filters.serviceTerms.includes(details.term), filters.serviceTerms.join(", "));
        if (details.empty) assert.deepEqual(filters.serviceTerms, []);
        for (const key of ["from", "to", "after", "afterExclusive"] as const) {
          if (details[key] !== undefined) assert.equal(filters[key], details[key]);
        }
      }
    }
    passes++;
    process.stdout.write("PASS " + label + "\n");
  } catch (error) {
    process.stdout.write("FAIL " + label + " " + (error instanceof Error ? error.message : "") + "\n");
  }
}

assert.equal(withinAssistantBudget(2000, 2000), true);
assert.equal(withinAssistantBudget(2001, 2000), false);
assert.equal(withinAssistantBudget(0, 2000), false);
assert.equal(withinAssistantBudget(Number.NaN, 2000), false);
assert.deepEqual(readAssistantCommand("a".repeat(181)), { kind: "unsupported" });
assert.equal(new Set(Object.values(NAVIGATION_TOOLS)).size, 4);
const ordered = timings.sort((a, b) => a - b);
const percentile = (p: number) => ordered[Math.ceil((ordered.length - 1) * p)]!.toFixed(2);
process.stdout.write(
  "HOLDOUT cases=" + fixtures.length + " intent_pass=" + correctIntent + " full_pass=" + passes +
  " fails=" + (fixtures.length - passes) + " parser_p50_ms=" + percentile(0.5) +
  " parser_p95_ms=" + percentile(0.95) + "\n",
);
if (passes !== fixtures.length) process.exitCode = 1;
