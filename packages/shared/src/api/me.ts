import { z } from "zod";
import { AuthTokensSchema, RoleSchema } from "./auth";

export const ClinicIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9-]+$/, "clinicId: lowercase letters, digits and dashes");

export const MembershipSchema = z.object({
  clinicId: ClinicIdSchema,
  clinicName: z.string(),
  role: RoleSchema,
  /** Branches of the clinic available in this role; empty = all branches of the clinic. */
  branchIds: z.array(z.number().int()),
});
export type Membership = z.infer<typeof MembershipSchema>;

export const MeSchema = z.object({
  userId: z.string(),
  displayName: z.string(),
  phoneMasked: z.string(),
  roles: z.array(RoleSchema),
  activeRole: RoleSchema,
  /** Memberships of the ACTIVE role only — switching roles never reveals the other role's data. */
  memberships: z.array(MembershipSchema),
  consentAcceptedAt: z.string().nullable(),
  demo: z.boolean(),
});
export type Me = z.infer<typeof MeSchema>;

export const AuthResponseSchema = z.object({
  tokens: AuthTokensSchema,
  me: MeSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const ActiveRoleBodySchema = z.object({ role: RoleSchema });
export type ActiveRoleBody = z.infer<typeof ActiveRoleBodySchema>;

/** Version of the personal-data processing consent text shown in the app. */
export const CONSENT_VERSION = "2026-12-10";
export const ConsentBodySchema = z.object({ version: z.literal(CONSENT_VERSION) });
export type ConsentBody = z.infer<typeof ConsentBodySchema>;
