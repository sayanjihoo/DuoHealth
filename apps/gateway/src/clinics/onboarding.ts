import { z } from "zod";
import {
  createClinicLimiter,
  MyDocClient,
  MyDocError,
  type MyDocBranch,
} from "@mydoc/mydoc-client";
import {
  AppError,
  CapabilityModeSchema,
  CAPABILITIES,
  ClinicIdSchema,
  ClinicSourceSchema,
} from "@mydoc/shared";
import { encryptSecret } from "../lib/crypto";
import { LIVE_CLINIC_CAPABILITIES } from "../http/context";
import type { ClinicRecord, Storage } from "../storage/types";
import { loadPatientSources, selectPatientSource } from "./patientSources";

export const NewClinicSchema = z.object({
  id: ClinicIdSchema,
  name: z.string().min(2).max(200),
  city: z.string().max(100).nullable().default(null),
  baseUrl: z.string().url().default("https://api.my-doc.kz/api"),
  /** MyDoc subscriber token. Encrypted before storage, never returned. */
  token: z.string().min(8).max(512),
  source: ClinicSourceSchema.default("mydoc"),
  patientSourceId: z.number().int().positive().nullable().optional(),
  defaultCountryId: z.number().int().positive().default(1),
  slotStepMin: z.number().int().min(5).max(60).default(15),
  branchesMeta: z
    .record(z.string(), z.object({ address: z.string().max(300).nullable() }))
    .default({}),
  capabilities: z.partialRecord(z.enum(CAPABILITIES), CapabilityModeSchema).default({}),
});
export type NewClinic = z.input<typeof NewClinicSchema>;

/**
 * Connects a clinic without an app release. For a verified connection, checks access to branches
 * and a usable booking source before encrypting the token and storing the clinic.
 */
export async function onboardClinic(
  input: NewClinic,
  options: {
    storage: Storage;
    tokenKey: Buffer;
    verify: boolean;
    minTimeMs?: number;
    fetch?: typeof fetch;
  },
): Promise<{ record: ClinicRecord; branches: MyDocBranch[] }> {
  const data = NewClinicSchema.parse(input);
  const existing = await options.storage.clinics.get(data.id);
  let patientSourceId =
    data.patientSourceId === undefined ? (existing?.patientSourceId ?? null) : data.patientSourceId;
  if (data.source === "mock") patientSourceId ??= 1;
  let branches: MyDocBranch[] = [];
  if (options.verify) {
    const limiter = createClinicLimiter({ minTimeMs: options.minTimeMs ?? 2_000 });
    const probe = new MyDocClient({
      baseUrl: data.baseUrl,
      token: data.token,
      clinicId: data.id,
      limiter,
      timeoutMs: 10_000,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    let endpoint = "/branches";
    try {
      branches = (await probe.branches({ limit: 50 })).items;
      if (!branches.length) throw new AppError("VALIDATION", "У подписчика MyDoc нет филиалов.");
      if (data.source === "mydoc" && data.capabilities.booking !== "unavailable") {
        endpoint = "/patientsources";
        const sources = await loadPatientSources(probe);
        const selected = selectPatientSource(sources, patientSourceId);
        if (selected === undefined) {
          const ids = [...sources.ids].slice(0, 10).join(", ");
          throw new AppError(
            "VALIDATION",
            ids
              ? `Укажите доступный ID источника записи из /patientsources. Найденные ID: ${ids}.`
              : "У подписчика MyDoc нет источников записи. Добавьте источник в МИС.",
          );
        }
        patientSourceId = selected;
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      const detail =
        error instanceof MyDocError ? `${error.kind} ${error.httpStatus ?? ""}`.trim() : "network";
      const message =
        endpoint === "/branches"
          ? `MyDoc не принял токен или адрес (${detail}).`
          : `Не удалось проверить источники записи в MyDoc (${detail}).`;
      throw new AppError("VALIDATION", message);
    } finally {
      await limiter.stop();
    }
  }
  const record: ClinicRecord = {
    id: data.id,
    name: data.name,
    city: data.city,
    source: data.source,
    baseUrl: data.baseUrl,
    encryptedToken: encryptSecret(data.token, options.tokenKey),
    capabilities: { ...LIVE_CLINIC_CAPABILITIES, ...data.capabilities },
    patientSourceId,
    defaultCountryId: data.defaultCountryId,
    branchesMeta: data.branchesMeta,
    slotStepMin: data.slotStepMin,
    createdAt: existing?.createdAt ?? new Date(),
  };
  await options.storage.clinics.upsert(record);
  return { record, branches };
}
