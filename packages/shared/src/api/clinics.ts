import { z } from "zod";
import { ClinicIdSchema } from "./me";

/**
 * Every operation group of ТЗ п. 9.1 is a capability with a per-clinic mode:
 * live = existing MyDoc API · demo = mock behind an adapter (badge in UI) ·
 * unavailable = needs a MyDoc API method that does not exist yet.
 */
export const CAPABILITIES = [
  "auth",
  "booking",
  "records",
  "protocols",
  "documents",
  "labResults",
  "media",
  "bonuses",
  "payments",
  "onlinePayment",
  "events",
] as const;
export const CapabilitySchema = z.enum(CAPABILITIES);
export type Capability = z.infer<typeof CapabilitySchema>;

export const CapabilityModeSchema = z.enum(["live", "demo", "unavailable"]);
export type CapabilityMode = z.infer<typeof CapabilityModeSchema>;

export const CapabilityMapSchema = z.record(CapabilitySchema, CapabilityModeSchema);
export type CapabilityMap = z.infer<typeof CapabilityMapSchema>;

export const BranchSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  shortName: z.string().nullable(),
  /** MyDoc /branches has no address — it comes from the gateway clinic registry. */
  address: z.string().nullable(),
});
export type Branch = z.infer<typeof BranchSchema>;

export const ClinicSchema = z.object({
  id: ClinicIdSchema,
  name: z.string(),
  city: z.string().nullable(),
  branches: z.array(BranchSchema),
  capabilities: CapabilityMapSchema,
});
export type Clinic = z.infer<typeof ClinicSchema>;

export const ClinicsQuerySchema = z.object({
  /** records = clinics where the patient has a card; booking = every connected clinic. */
  purpose: z.enum(["records", "booking"]).default("records"),
});
export type ClinicsQuery = z.infer<typeof ClinicsQuerySchema>;

export const ClinicsResponseSchema = z.object({ clinics: z.array(ClinicSchema) });
export type ClinicsResponse = z.infer<typeof ClinicsResponseSchema>;
