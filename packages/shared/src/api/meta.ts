import { z } from "zod";
import { CapabilityMapSchema } from "./clinics";

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  uptimeSec: z.number(),
  authProvider: z.enum(["demo", "mydoc"]),
  storage: z.enum(["memory", "postgres"]),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const CapabilitiesResponseSchema = z.object({
  authProvider: z.enum(["demo", "mydoc"]),
  clinics: z.record(z.string(), CapabilityMapSchema),
});
export type CapabilitiesResponse = z.infer<typeof CapabilitiesResponseSchema>;
