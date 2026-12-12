import { PRIORITY } from "@mydoc/mydoc-client";
import { normalizePhone, type Role } from "@mydoc/shared";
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
 * parallel. An IIN lookup must be complete and unique, and the phone must match the verified
 * identity. When a clinic cannot answer, retain its existing link without creating a new one.
 */
export async function linkPatientCards(
  storage: Storage,
  registry: ClinicRegistry,
  userId: string,
  iin: string,
  verifiedPhone: string,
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
        const matches = res.items.filter((p) => p.iin === iin);
        if (res.truncated || matches.length > 1) return null;
        const card = matches[0];
        if (card && normalizePhone(card.phone ?? "") !== verifiedPhone) return null;
        const booked = previous.find((m) => m.clinicId === clinic.id && m.linkedBy === "booking");
        if (!card && booked?.mydocPatientId) {
          const lookup = await client.patients(
            { id: booked.mydocPatientId, limit: 2 },
            { maxPages: 1, priority: PRIORITY.interactive },
          );
          const candidates = lookup.items.filter((p) => p.id === booked.mydocPatientId);
          if (
            !lookup.truncated &&
            candidates.length === 1 &&
            normalizePhone(candidates[0]!.phone ?? "") === verifiedPhone
          )
            return booked;
        }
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
          : null;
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
