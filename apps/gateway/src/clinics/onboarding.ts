import { z } from "zod";
import { createClinicLimiter, MyDocClient, MyDocError } from "@mydoc/mydoc-client";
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

export const NewClinicSchema = z.object({
  id: ClinicIdSchema,
  name: z.string().min(2).max(200),
  city: z.string().max(100).nullable().default(null),
  baseUrl: z.string().url().default("https://api.my-doc.kz/api"),
  /** MyDoc subscriber token. Encrypted before storage, never returned. */
  token: z.string().min(8).max(512),
  source: ClinicSourceSchema.default("mydoc"),
  patientSourceId: z.number().int().positive().default(1),
  defaultCountryId: z.number().int().positive().default(1),
  slotStepMin: z.number().int().min(5).max(60).default(15),
  branchesMeta: z
    .record(z.string(), z.object({ address: z.string().max(300).nullable() }))
    .default({}),
  capabilities: z.partialRecord(z.enum(CAPABILITIES), CapabilityModeSchema).default({}),
});
export type NewClinic = z.input<typeof NewClinicSchema>;

/**
 * Connects a clinic without an app release: checks the token with one GET /branches call,
 * encrypts it and stores the clinic. Used by the CLI and by POST /v1/admin/clinics.
 */
export async function onboardClinic(
  input: NewClinic,
  options: { storage: Storage; tokenKey: Buffer; verify: boolean; fetch?: typeof fetch },
): Promise<{ record: ClinicRecord; branches: number }> {
  const data = NewClinicSchema.parse(input);
  let branches = 0;
  if (options.verify) {
    const probe = new MyDocClient({
      baseUrl: data.baseUrl,
      token: data.token,
      clinicId: data.id,
      limiter: createClinicLimiter({ minTimeMs: 0 }),
      timeoutMs: 10_000,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    try {
      branches = (await probe.branches({ limit: 50 }, undefined)).items.length;
    } catch (error) {
      const detail =
        error instanceof MyDocError ? `${error.kind} ${error.httpStatus ?? ""}`.trim() : "network";
      throw new AppError("VALIDATION", `MyDoc не принял токен или адрес (${detail}).`, {
        cause: error,
      });
    }
  }
  const existing = await options.storage.clinics.get(data.id);
  const record: ClinicRecord = {
    id: data.id,
    name: data.name,
    city: data.city,
    source: data.source,
    baseUrl: data.baseUrl,
    encryptedToken: encryptSecret(data.token, options.tokenKey),
    capabilities: { ...LIVE_CLINIC_CAPABILITIES, ...data.capabilities },
    patientSourceId: data.patientSourceId,
    defaultCountryId: data.defaultCountryId,
    branchesMeta: data.branchesMeta,
    slotStepMin: data.slotStepMin,
    createdAt: existing?.createdAt ?? new Date(),
  };
  await options.storage.clinics.upsert(record);
  return { record, branches };
}
