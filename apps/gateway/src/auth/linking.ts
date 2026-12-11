import { PRIORITY } from "@mydoc/mydoc-client";
import type { Role } from "@mydoc/shared";
import type { ClinicRegistry } from "../clinics/registry";
import type { MembershipRecord, Storage } from "../storage/types";
import type { AuthIdentity } from "./provider";

export interface LinkResult {
  memberships: MembershipRecord[];
  /** Clinics where MyDoc could not be reached; previous links were kept. */
  unreachable: string[];
}

/**
 * Finds the patient's EXISTING cards by IIN — the primary key per ТЗ 2.4 — in every connected
 * clinic, using the documented GET /patients?iin=. Never creates cards. Clinics are queried in
 * parallel (each has its own limiter); if one is down, its previous link is kept. A card linked
 * at the first booking in the app (phone confirmed) is kept as well.
 */
export async function linkPatientCards(
  storage: Storage,
  registry: ClinicRegistry,
  userId: string,
  iin: string,
): Promise<LinkResult> {
  const clinics = (await registry.accountClinics()).filter(
    (clinic) => clinic.capabilities.records !== "unavailable",
  );
  const previous = await storage.memberships.listByUser(userId, "patient");
  const unreachable: string[] = [];

  const results = await Promise.all(
    clinics.map(async (clinic): Promise<MembershipRecord | null> => {
      try {
        const client = await registry.client(clinic.id);
        const res = await client.patients(
          { iin, limit: 5 },
          { maxPages: 1, priority: PRIORITY.interactive },
        );
        const card = res.items.find((p) => p.iin === iin);
        return card
          ? {
              userId,
              role: "patient",
              clinicId: clinic.id,
              mydocPatientId: card.id,
              mydocUserId: null,
              branchIds: [],
              linkedAt: new Date(),
              linkedBy: "iin" as const,
            }
          : (previous.find((m) => m.clinicId === clinic.id && m.linkedBy === "booking") ?? null);
      } catch {
        unreachable.push(clinic.id);
        return previous.find((m) => m.clinicId === clinic.id) ?? null;
      }
    }),
  );

  const memberships = results.filter((m): m is MembershipRecord => m !== null);
  await storage.memberships.replaceForRole(userId, "patient", memberships);
  return { memberships, unreachable };
}

/** Doctor access comes from the auth provider (MyDoc /users has no phone to match by). */
export async function linkDoctorAccess(
  storage: Storage,
  registry: ClinicRegistry,
  userId: string,
  identity: AuthIdentity,
): Promise<MembershipRecord[]> {
  const known = new Set((await registry.accountClinics()).map((c) => c.id));
  const memberships: MembershipRecord[] = (identity.doctor?.clinics ?? [])
    .filter((c) => known.has(c.clinicId))
    .map((c) => ({
      userId,
      role: "doctor" as Role,
      clinicId: c.clinicId,
      mydocPatientId: null,
      mydocUserId: c.mydocUserId,
      branchIds: c.branchIds,
      linkedAt: new Date(),
    }));
  await storage.memberships.replaceForRole(userId, "doctor", memberships);
  return memberships;
}
