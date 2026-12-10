/**
 * Connect a clinic without an app release.
 *
 *   MYDOC_TOKEN=<subscriber token> pnpm --filter @mydoc/gateway clinic:add -- \
 *     --id gamma --name "Клиника Гамма" --city Петропавловск \
 *     [--base-url https://api.my-doc.kz/api] [--address 301="ул. Абая, 10"] [--no-verify]
 *
 * The token is read from the MYDOC_TOKEN env var (never from argv, which lands in shell history),
 * checked with one GET /branches call, encrypted with CLINIC_TOKEN_ENC_KEY and stored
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

const branchesMeta = Object.fromEntries(
  (values.address ?? []).map((pair) => {
    const [branchId, ...rest] = pair.split("=");
    return [String(branchId), { address: rest.join("=").replace(/^"|"$/g, "") || null }];
  }),
);

const storage = await createStorage(config);
const { record, branches } = await onboardClinic(
  {
    id: values.id,
    name: values.name,
    city: values.city ?? null,
    token,
    branchesMeta,
    ...(values["base-url"] ? { baseUrl: values["base-url"] } : {}),
  },
  { storage, tokenKey: config.clinicTokenKey, verify: !values["no-verify"] },
);
console.log(
  `Клиника «${record.name}» (${record.id}) подключена: филиалов в MyDoc — ${branches}. ` +
    `Перезапустите шлюз или вызовите POST /v1/admin/clinics.`,
);
if ("close" in storage) await (storage as { close(): Promise<void> }).close();
