import { isDeepStrictEqual } from "node:util";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

type LabCase = {
  value: number;
  unit: string;
  reference: { min: number; max: number; unit: string } | null;
  status: string;
  reason: string | null;
};
type Suite = {
  today: string;
  placeNames: string[];
  booking: [string, string, object | string][];
  lab: LabCase[];
};

const split = process.argv[2] ?? "development";
if (split !== "development" && split !== "holdout") throw new Error("Unknown split");
const source = process.argv[3] ?? ".";
const suite = JSON.parse(
  readFileSync(new URL(`./${split}.json`, import.meta.url), "utf8"),
) as Suite;
const importSource = (p: string) => import(pathToFileURL(resolve(source, p)).href);
const { parseBookingRequest } = await importSource("packages/shared/src/bookingAssistant.ts");
const labs = await importSource("apps/gateway/src/assistant/examples.ts");
const selectors = suite.booking.map(([language, input, expected]) => {
  const actual: unknown = parseBookingRequest(input, suite.placeNames, suite.today);
  return { language, input, expected, actual, ok: isDeepStrictEqual(actual, expected) };
});
const comparisons = suite.lab.map(({ status, reason, ...row }) => {
  const input = { marker: "hemoglobin", ...row };
  const actual = labs.compareLabRow
    ? labs.compareLabRow(input)
    : { status: labs.referenceStatus(input), reason: null };
  return {
    input: row,
    expected: { status, reason },
    actual,
    statusOk: actual.status === status,
    reasonOk: actual.reason === reason,
  };
});

const score = (passed: number, total: number) => ({ passed, total });
const clarifications = selectors.filter((item) => typeof item.expected === "string");
console.log(
  JSON.stringify(
    {
      split,
      booking: score(selectors.filter((item) => item.ok).length, selectors.length),
      bookingFilters: score(
        selectors.filter((item) => item.ok && typeof item.expected !== "string").length,
        selectors.length - clarifications.length,
      ),
      clarifications: score(clarifications.filter((item) => item.ok).length, clarifications.length),
      labStatus: score(comparisons.filter((item) => item.statusOk).length, comparisons.length),
      labReasons: score(comparisons.filter((item) => item.reasonOk).length, comparisons.length),
      selectors,
      comparisons,
    },
    null,
    2,
  ),
);
