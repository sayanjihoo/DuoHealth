import { z } from "zod";
import { ClinicIdSchema, normalizePhone } from "@mydoc/shared";

/**
 * Accounts the clinic issued for people who sign in to MyDoc today, set in the hosting panel
 * (never in Git). MyDoc's API has no method to check a password yet (docs/questions.md, 12 Dec),
 * so the gateway checks the password the clinic issued, and everything the person then sees is
 * read live from MyDoc for the record this account is bound to:
 *
 *   MYDOC_ACCOUNT_<KEY>_ROLE        patient | doctor
 *   MYDOC_ACCOUNT_<KEY>_CLINIC      gateway clinic id of a MYDOC_CLINIC_<ID>_* clinic (e.g. md)
 *   MYDOC_ACCOUNT_<KEY>_PHONE       login phone, any format (+7 776 …)
 *   MYDOC_ACCOUNT_<KEY>_PASSWORD    the password the clinic issued (secret)
 *   MYDOC_ACCOUNT_<KEY>_USER_ID     doctor: MyDoc /users id (the API has no phone for staff)
 *   MYDOC_ACCOUNT_<KEY>_BRANCH_IDS  doctor, optional: branches, default every branch of the clinic
 *   MYDOC_ACCOUNT_<KEY>_PATIENT_ID  patient, optional: card id when the phone finds several cards
 */
const PATTERN =
  /^MYDOC_ACCOUNT_([A-Z0-9_]+?)_(ROLE|CLINIC|PHONE|PASSWORD|USER_ID|BRANCH_IDS|PATIENT_ID)$/;

const positiveInt = z.coerce.number().int().positive();

const AccountSchema = z
  .object({
    key: z.string(),
    role: z.enum(["patient", "doctor"]),
    clinicId: ClinicIdSchema,
    phone: z.string().transform((value, ctx) => {
      const phone = normalizePhone(value);
      if (!phone) {
        ctx.addIssue({ code: "custom", message: "PHONE is not a phone number" });
        return z.NEVER;
      }
      return phone;
    }),
    password: z.string().min(6, "PASSWORD must be at least 6 characters").max(200),
    userId: positiveInt.optional(),
    branchIds: z.array(positiveInt).optional(),
    patientId: positiveInt.optional(),
  })
  .refine((a) => a.role !== "doctor" || a.userId !== undefined, {
    message: "USER_ID (MyDoc /users id) is required for a doctor",
  })
  .refine((a) => a.role !== "patient" || (a.userId === undefined && !a.branchIds), {
    message: "USER_ID and BRANCH_IDS are for doctors only",
  });

export type ClinicAccount = z.infer<typeof AccountSchema>;

export function accountsFromEnv(source: NodeJS.ProcessEnv): ClinicAccount[] {
  const groups = new Map<string, Partial<Record<string, string>>>();
  for (const [name, value] of Object.entries(source)) {
    const m = PATTERN.exec(name);
    if (!m || value === undefined || value.trim() === "") continue;
    const group = groups.get(m[1]!) ?? {};
    group[m[2]!] = value.trim();
    groups.set(m[1]!, group);
  }
  const accounts: ClinicAccount[] = [];
  for (const [key, g] of groups) {
    const parsed = AccountSchema.safeParse({
      key,
      role: g.ROLE?.toLowerCase(),
      clinicId: g.CLINIC?.toLowerCase(),
      phone: g.PHONE ?? "",
      password: g.PASSWORD ?? "",
      userId: g.USER_ID,
      branchIds: g.BRANCH_IDS?.split(",").map((v) => v.trim()),
      patientId: g.PATIENT_ID,
    });
    if (!parsed.success) {
      // Never echo values: one of them is a password.
      const fields = parsed.error.issues
        .map((i) => `${i.path.join(".") || "account"}: ${i.message}`)
        .join("; ");
      throw new Error(`Invalid MYDOC_ACCOUNT_${key}_*: ${fields}`);
    }
    accounts.push(parsed.data);
  }
  const seen = new Set<string>();
  for (const a of accounts) {
    const id = `${a.role}:${a.phone}`;
    if (seen.has(id)) throw new Error(`Two MYDOC_ACCOUNT_* entries share a ${a.role} phone`);
    seen.add(id);
  }
  return accounts.sort((a, b) => a.key.localeCompare(b.key));
}
