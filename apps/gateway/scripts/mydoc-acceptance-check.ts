/**
 * Read-only acceptance check of the authorized MyDoc subscriber for the customer's requirements:
 * two real branches, their specialties, doctors, services and free windows, and — for one
 * approved demonstration record — the visit history and protocol ownership.
 *
 *   MYDOC_TEST_TOKEN=…                    authorized subscriber token (env only, never argv)
 *   MYDOC_TEST_API_URL=…                  optional, default https://api.my-doc.kz/api
 *   MYDOC_TEST_BRANCH_IDS=2,19            optional, default every branch of the token
 *   MYDOC_TEST_PATIENT_ID=…               optional, an approved demonstration record only
 *
 *   pnpm --filter @mydoc/gateway mydoc:acceptance [-- --names] [--out report.json]
 *
 * Every request is GET (the transport refuses others). `--names` adds the public catalog names
 * (branches, specialties, doctors, services) for preparing the demonstration; keep such a report
 * out of Git. Patient output is always counts, statuses and dates. Exit code 1 on any FAIL.
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { verifyMyDoc } from "../src/verify/mydocReadOnly";

const { values } = parseArgs({
  options: {
    names: { type: "boolean", default: false },
    out: { type: "string" },
  },
});

const env = process.env;
const token = env.MYDOC_TEST_TOKEN;
if (!token) {
  console.error("BLOCKED: configure the authorized test subscriber in MYDOC_TEST_TOKEN");
  process.exit(2);
}

function ids(value: string | undefined): number[] | undefined {
  if (!value?.trim()) return undefined;
  const parsed = value.split(",").map((v) => Number(v.trim()));
  if (parsed.some((n) => !Number.isSafeInteger(n) || n <= 0)) {
    console.error("BLOCKED: MYDOC_TEST_BRANCH_IDS must be positive integers separated by commas");
    process.exit(2);
  }
  return parsed;
}

const patientId = env.MYDOC_TEST_PATIENT_ID ? Number(env.MYDOC_TEST_PATIENT_ID) : undefined;
if (patientId !== undefined && !(Number.isSafeInteger(patientId) && patientId > 0)) {
  console.error("BLOCKED: MYDOC_TEST_PATIENT_ID must be a positive integer");
  process.exit(2);
}

const started = Date.now();
try {
  const branchIds = ids(env.MYDOC_TEST_BRANCH_IDS);
  const report = await verifyMyDoc({
    baseUrl: env.MYDOC_TEST_API_URL?.trim() || "https://api.my-doc.kz/api",
    token,
    includeCatalogNames: values.names,
    ...(branchIds ? { branchIds } : {}),
    ...(patientId !== undefined ? { patientId } : {}),
  });
  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (values.out) await writeFile(values.out, json, { mode: 0o600 });
  else process.stdout.write(json);

  const lines = [
    `evidence: ${report.evidence} (${report.targetHost}), ${report.requests} GET, refused writes ${report.refusedWrites}`,
    ...report.branches.map(
      (b) =>
        `branch ${b.code ?? b.branchId}: ${b.counts.onlineServices} online services, ` +
        `${b.counts.bookableDoctors} doctors, ${b.counts.specialties} specialties, ` +
        `${b.counts.slotWindows} windows in ${b.counts.availabilityProbes} probes`,
    ),
    ...(report.patient
      ? [
          `approved record: ${report.patient.visits.total} visits ` +
            `(${report.patient.visits.firstDay ?? "—"}…${report.patient.visits.lastDay ?? "—"}), ` +
            `${report.patient.protocols.final} final protocols`,
        ]
      : ["approved record: not checked (MYDOC_TEST_PATIENT_ID unset)"]),
    ...[...report.branches.flatMap((b) => b.checks), ...(report.patient?.checks ?? [])]
      .filter((c) => c.status === "FAIL" || c.status === "WARN")
      .map((c) => `${c.status} ${c.id}: ${c.detail}`),
    `summary: ${report.summary.pass} PASS, ${report.summary.warn} WARN, ${report.summary.fail} FAIL, ` +
      `${report.summary.skip} SKIP in ${Math.round((Date.now() - started) / 1000)} s`,
  ];
  console.error(lines.join("\n"));
  process.exitCode = report.summary.fail > 0 ? 1 : 0;
} catch (error) {
  // MyDocError text names the method, path and API message — never the token or response body.
  console.error(`STOPPED: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
}
