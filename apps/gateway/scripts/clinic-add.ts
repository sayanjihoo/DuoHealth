/**
 * Connect a clinic without an app release.
 *
 *   MYDOC_TOKEN=<subscriber token> pnpm --filter @mydoc/gateway clinic:add -- \
 *     --id gamma --name "Клиника Гамма" --city Петропавловск \
 *     [--base-url https://api.my-doc.kz/api] [--source-id 3] [--address 301="ул. Абая, 10"] [--no-verify]
 *
 * The token is read from the MYDOC_TOKEN env var (never from argv, which lands in shell history),
 * checked against /branches and /patientsources, encrypted with CLINIC_TOKEN_ENC_KEY and stored
 * (PostgreSQL for STORAGE=postgres, CLINICS_FILE for STORAGE=memory).
 */
import { parseArgs } from "node:util";
import { onboardClinic } from "../src/clinics/onboarding";
import { loadConfig } from "../src/config";
import { createStorage } from "../src/app";

const { values } = parseArgs({
  options: {
    id: { type: "string" },
    name: { type: "string" },
    city: { type: "string" },
    "base-url": { type: "string" },
    "source-id": { type: "string" },
    address: { type: "string", multiple: true },
    "no-verify": { type: "boolean", default: false },
  },
});

const config = loadConfig();
if (config.storage === "memory" && !config.clinicsFile) {
  console.error("Set STORAGE=postgres with DATABASE_URL, or STORAGE=memory with CLINICS_FILE.");
  process.exit(1);
}
const token = process.env.MYDOC_TOKEN;
if (!values.id || !values.name || !token) {
  console.error("Required: --id, --name and the MYDOC_TOKEN environment variable.");
  process.exit(1);
}

const sourceId = values["source-id"];
if (
  sourceId !== undefined &&
  (!/^\d+$/.test(sourceId) || !Number.isSafeInteger(Number(sourceId)) || Number(sourceId) < 1)
) {
  console.error("--source-id must be a positive integer from /patientsources.");
  process.exit(1);
}

const branchesMeta = Object.fromEntries(
  (values.address ?? []).map((pair) => {
    const [branchId, ...rest] = pair.split("=");
    return [String(branchId), { address: rest.join("=").replace(/^"|"$/g, "") || null }];
  }),
);

const storage = await createStorage(config);
try {
  const { record, branches } = await onboardClinic(
    {
      id: values.id,
      name: values.name,
      city: values.city ?? null,
      token,
      branchesMeta,
      ...(values["base-url"] ? { baseUrl: values["base-url"] } : {}),
      ...(sourceId === undefined ? {} : { patientSourceId: Number(sourceId) }),
    },
    {
      storage,
      tokenKey: config.clinicTokenKey,
      apiOrigins: config.mydocApiOrigins,
      verify: !values["no-verify"],
      minTimeMs: config.mydocMinTimeMs,
    },
  );
  console.log(
    `Клиника «${record.name}» (${record.id}) подключена. ` +
      `Филиалов проверено: ${branches.length}. Источник записи: ${record.patientSourceId ?? "авто"}.`,
  );
} finally {
  if ("close" in storage) await (storage as { close(): Promise<void> }).close();
}
