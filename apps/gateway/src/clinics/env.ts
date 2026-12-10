import { z } from "zod";
import { ClinicIdSchema } from "@mydoc/shared";
import type { NewClinic } from "./onboarding";

/**
 * Live MyDoc clinics set in the hosting panel, without a terminal or a database:
 *
 *   MYDOC_CLINIC_<ID>_TOKEN       MyDoc subscriber token (required; secret)
 *   MYDOC_CLINIC_<ID>_NAME        name shown in the app (required)
 *   MYDOC_CLINIC_<ID>_CITY        optional
 *   MYDOC_CLINIC_<ID>_URL         optional, default https://api.my-doc.kz/api
 *   MYDOC_CLINIC_<ID>_SOURCE_ID   optional, «откуда узнали» (/patientsources) for new patients
 *
 * <ID> is Latin letters, digits and «_»; the clinic id is it in lower case with «-»
 * (MYDOC_CLINIC_MD_TEST_TOKEN → «md-test»). Tokens are encrypted at startup like any other clinic.
 */
const PATTERN = /^MYDOC_CLINIC_([A-Z0-9_]+?)_(TOKEN|NAME|CITY|URL|SOURCE_ID)$/;

const EnvClinicSchema = z.object({
  id: ClinicIdSchema,
  token: z.string().trim().min(8, "TOKEN is required").max(512),
  name: z.string().trim().min(2, "NAME is required").max(200),
  city: z.string().trim().max(100).nullable(),
  baseUrl: z.string().url().optional(),
  patientSourceId: z.coerce.number().int().positive().optional(),
});

export function clinicsFromEnv(source: NodeJS.ProcessEnv): NewClinic[] {
  const groups = new Map<string, Partial<Record<string, string>>>();
  for (const [name, value] of Object.entries(source)) {
    const m = PATTERN.exec(name);
    if (!m || value === undefined || value.trim() === "") continue;
    const key = m[1]!;
    const group = groups.get(key) ?? {};
    group[m[2]!] = value;
    groups.set(key, group);
  }
  const clinics: NewClinic[] = [];
  for (const [key, g] of groups) {
    const parsed = EnvClinicSchema.safeParse({
      id: key.toLowerCase().replace(/_/g, "-"),
      token: g.TOKEN ?? "",
      name: g.NAME ?? "",
      city: g.CITY?.trim() || null,
      baseUrl: g.URL?.trim() || undefined,
      patientSourceId: g.SOURCE_ID?.trim() || undefined,
    });
    if (!parsed.success) {
      // Never echo the values: one of them is a token.
      const fields = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid MYDOC_CLINIC_${key}_*: ${fields}`);
    }
    const { baseUrl, patientSourceId, ...rest } = parsed.data;
    clinics.push({
      ...rest,
      source: "mydoc",
      ...(baseUrl ? { baseUrl } : {}),
      ...(patientSourceId ? { patientSourceId } : {}),
    });
  }
  return clinics.sort((a, b) => a.id.localeCompare(b.id));
}
