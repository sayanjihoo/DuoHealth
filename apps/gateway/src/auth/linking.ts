import { PRIORITY } from "@mydoc/mydoc-client";
import { normalizePhone, type ClinicSource, type Role } from "@mydoc/shared";
import type { ClinicRegistry } from "../clinics/registry";
import type { MembershipRecord, Storage } from "../storage/types";
import type { AuthIdentity } from "./provider";

export interface LinkResult {
  memberships: MembershipRecord[];
  /** Clinics whose lookup failed. The account must authenticate again to retry the lookup. */
  unreachable: string[];
}

export const LIVE_PATIENT_LINK_TTL_MS = 30 * 60_000;

/** linkedAt is the last successful identity check, never the last time a session was used. */
export function membershipIsCurrent(
  membership: MembershipRecord,
  source: ClinicSource,
  now: number,
): boolean {
  if (source !== "mydoc") return true;
  const age = now - membership.linkedAt.getTime();
  const proven =
    membership.role === "patient"
      ? !!membership.mydocPatientId
      : !!membership.mydocUserId && membership.branchIds.length > 0;
  return proven && age >= 0 && age < LIVE_PATIENT_LINK_TTL_MS;
}

/**
 * Finds the patient's EXISTING cards by IIN — the primary key per ТЗ 2.4 — in every connected
 * clinic, using the documented GET /patients?iin=. Never creates cards. Clinics are queried in
 * parallel. An IIN lookup must be complete and unique, and the phone must match the verified
 * identity. A failed live lookup revokes the previous link; a new verified login can restore it.
 */
export async function linkPatientCards(
  storage: Storage,
  registry: ClinicRegistry,
  userId: string,
  iin: string,
  verifiedPhone: string,
  now: () => number = Date.now,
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
        if (clinic.source === "mock" && !card && booked?.mydocPatientId) {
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
              linkedAt: new Date(now()),
              linkedBy: "iin" as const,
            }
          : null;
      } catch {
        unreachable.push(clinic.id);
        return clinic.source === "mock"
          ? (previous.find((m) => m.clinicId === clinic.id) ?? null)
          : null;
      }
    }),
  );

  const memberships = results.filter((m): m is MembershipRecord => m !== null);
  await storage.memberships.replaceForRole(userId, "patient", memberships);
  return { memberships, unreachable };
}

/**
 * Cards the auth provider resolved live in MyDoc (the only card with the login phone). They are
 * the patient's memberships as they are; linkedAt starts the same re-check window as IIN links.
 */
export async function linkResolvedCards(
  storage: Storage,
  registry: ClinicRegistry,
  userId: string,
  cards: { clinicId: string; patientId: number }[],
  now: () => number = Date.now,
): Promise<LinkResult> {
  const known = new Set((await registry.accountClinics()).map((c) => c.id));
  const memberships: MembershipRecord[] = cards
    .filter((card) => known.has(card.clinicId))
    .map((card) => ({
      userId,
      role: "patient",
      clinicId: card.clinicId,
      mydocPatientId: card.patientId,
      mydocUserId: null,
      branchIds: [],
      linkedAt: new Date(now()),
      linkedBy: "phone" as const,
    }));
  await storage.memberships.replaceForRole(userId, "patient", memberships);
  return { memberships, unreachable: [] };
}

/** Doctor access comes from the auth provider (MyDoc /users has no phone to match by). */
export async function linkDoctorAccess(
  storage: Storage,
  registry: ClinicRegistry,
  userId: string,
  identity: AuthIdentity,
  now: () => number = Date.now,
): Promise<MembershipRecord[]> {
  const known = new Map((await registry.accountClinics()).map((c) => [c.id, c.source]));
  const memberships: MembershipRecord[] = (identity.doctor?.clinics ?? [])
    .filter(
      (c) => known.has(c.clinicId) && (known.get(c.clinicId) === "mock" || c.branchIds.length > 0),
    )
    .map((c) => ({
      userId,
      role: "doctor" as Role,
      clinicId: c.clinicId,
      mydocPatientId: null,
      mydocUserId: c.mydocUserId,
      branchIds: c.branchIds,
      linkedAt: new Date(now()),
    }));
  await storage.memberships.replaceForRole(userId, "doctor", memberships);
  return memberships;
}
