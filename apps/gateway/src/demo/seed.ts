import { hash } from "@node-rs/argon2";
import { DEMO_PASSWORD } from "../auth/provider";
import { encryptSecret } from "../lib/crypto";
import { DEMO_CLINIC_CAPABILITIES } from "../http/context";
import type { GatewayConfig } from "../config";
import type { DemoCredential, Storage } from "../storage/types";

/** Synthetic IINs of the demo cards in apps/mock-mydoc (start with 0000 — cannot exist). */
const DEMO_IIN = { serikova: "000000000101", petrov: "000000000202", nurlanov: "000000000303" };

export const DEMO_ACCOUNTS: Omit<DemoCredential, "passwordHash">[] = [
  {
    phone: "77000000001",
    displayName: "Серикова Динара",
    patientIin: DEMO_IIN.serikova,
    doctorClinics: [],
    otpEnabled: false,
  },
  {
    phone: "77000000002",
    displayName: "Петров Алексей",
    patientIin: DEMO_IIN.petrov,
    doctorClinics: [],
    otpEnabled: false,
  },
  {
    phone: "77000000101",
    displayName: "Ахметова Айгерим",
    patientIin: null,
    doctorClinics: [{ clinicId: "alpha", mydocUserId: 1101, branchIds: [] }],
    otpEnabled: true,
  },
  {
    phone: "77000000102",
    displayName: "Нурланов Ерлан",
    patientIin: DEMO_IIN.nurlanov,
    doctorClinics: [
      { clinicId: "alpha", mydocUserId: 1103, branchIds: [] },
      { clinicId: "beta", mydocUserId: 2103, branchIds: [] },
    ],
    otpEnabled: true,
  },
  {
    phone: "77000000103",
    displayName: "Ким Елена",
    patientIin: null,
    doctorClinics: [{ clinicId: "beta", mydocUserId: 2101, branchIds: [] }],
    otpEnabled: true,
  },
];

/** Registers the two synthetic clinics served by apps/mock-mydoc. */
export async function seedDemoClinics(storage: Storage, config: GatewayConfig): Promise<void> {
  const common = {
    source: "mock" as const,
    baseUrl: config.mock.url,
    capabilities: DEMO_CLINIC_CAPABILITIES,
    patientSourceId: 1,
    defaultCountryId: 1,
    slotStepMin: 15,
    createdAt: new Date(),
  };
  await storage.clinics.upsert({
    ...common,
    id: "alpha",
    name: "Демо-клиника «Альфа»",
    city: "Петропавловск",
    encryptedToken: encryptSecret(config.mock.tokens.alpha, config.clinicTokenKey),
    branchesMeta: {
      "101": { address: "г. Петропавловск, ул. Демонстрационная, 1 (демо-адрес)" },
      "102": { address: "г. Петропавловск, ул. Северная, 15 (демо-адрес)" },
    },
  });
  await storage.clinics.upsert({
    ...common,
    id: "beta",
    name: "Демо-клиника «Бета»",
    city: "Петропавловск",
    encryptedToken: encryptSecret(config.mock.tokens.beta, config.clinicTokenKey),
    branchesMeta: { "201": { address: "г. Петропавловск, пр. Тестовый, 42 (демо-адрес)" } },
  });
}

/** DEMO auth only: the five accounts from AGENTS.md §10, password demo1234. */
export async function seedDemoAccounts(storage: Storage): Promise<void> {
  const passwordHash = await hash(DEMO_PASSWORD);
  for (const account of DEMO_ACCOUNTS)
    await storage.demoCredentials.upsert({ ...account, passwordHash });
}
