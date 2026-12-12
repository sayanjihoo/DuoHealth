import type { FastifyRequest } from "fastify";
import { AppError, type CapabilityMap, type Me, type Role } from "@mydoc/shared";
import { maskPhone } from "@mydoc/shared";
import type { AuthProvider } from "../auth/provider";
import { membershipIsCurrent } from "../auth/linking";
import type { AuthContext, SessionService } from "../auth/sessions";
import type { ClinicDirectory } from "../clinics/directory";
import type { ClinicRegistry } from "../clinics/registry";
import type { Notifications } from "../notifications/service";
import type { GatewayConfig } from "../config";
import type { MembershipRecord, Storage } from "../storage/types";
import type { SyncWorker } from "../sync/worker";
import type { Waitlist } from "../waitlist/service";

export interface GatewayDeps {
  config: GatewayConfig;
  storage: Storage;
  registry: ClinicRegistry;
  /** Cached reference data of clinics (doctors, services, slots) */
  directory: ClinicDirectory;
  sessions: SessionService;
  authProvider: AuthProvider;
  /** Clock (ms); tests move it */
  now: () => number;
  waitlist: Waitlist;
  /** Follows /journaldatalog: inbox, slot cache, waitlist */
  sync: SyncWorker;
  /** Inbox + push: the only way events reach people */
  notifications: Notifications;
}

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

/** Capability modes of a real MyDoc clinic with today's API (ТЗ п. 9.1 vs api.my-doc.kz). */
export const LIVE_CLINIC_CAPABILITIES: CapabilityMap = {
  auth: "unavailable",
  booking: "live",
  records: "live",
  protocols: "unavailable",
  documents: "unavailable",
  labResults: "unavailable",
  media: "unavailable",
  bonuses: "unavailable",
  payments: "live",
  onlinePayment: "unavailable",
  events: "live",
  visitStatus: "unavailable",
};

/** Synthetic demo clinics: documented methods go to the mock, missing ones to /x-proposed. */
export const DEMO_CLINIC_CAPABILITIES: CapabilityMap = {
  ...LIVE_CLINIC_CAPABILITIES,
  auth: "demo",
  protocols: "demo",
  visitStatus: "demo",
  documents: "demo",
  labResults: "demo",
  media: "demo",
  bonuses: "demo",
};

/** Returns the authenticated context; route must be behind the auth guard. */
export function authOf(req: FastifyRequest): AuthContext {
  if (!req.auth) throw new AppError("UNAUTHORIZED");
  return req.auth;
}

export function requireRole(req: FastifyRequest, role: Role): AuthContext {
  const auth = authOf(req);
  if (auth.role !== role) throw new AppError("FORBIDDEN", "Действие недоступно в текущей роли.");
  return auth;
}

/**
 * The membership of the active role in a clinic, or FORBIDDEN. MyDoc ids (patient, doctor) are
 * always taken from here — never from the request.
 */
export async function membershipOf(
  deps: GatewayDeps,
  auth: AuthContext,
  clinicId: string,
): Promise<MembershipRecord> {
  const memberships = await accountMemberships(deps, auth);
  const membership = memberships.find((m) => m.clinicId === clinicId);
  if (!membership) {
    throw new AppError(
      "FORBIDDEN",
      "Нет доступа к данным этой клиники. При необходимости войдите заново.",
    );
  }
  return membership;
}

export async function accountMemberships(
  deps: GatewayDeps,
  auth: AuthContext,
): Promise<MembershipRecord[]> {
  const [memberships, clinics] = await Promise.all([
    deps.storage.memberships.listByUser(auth.user.id, auth.role),
    deps.registry.accountClinics(),
  ]);
  const sources = new Map(clinics.map((clinic) => [clinic.id, clinic.source]));
  const now = deps.now();
  return memberships.filter((membership) => {
    const source = sources.get(membership.clinicId);
    return source !== undefined && membershipIsCurrent(membership, source, now);
  });
}

export async function buildMe(deps: GatewayDeps, auth: AuthContext): Promise<Me> {
  const [memberships, records] = await Promise.all([
    accountMemberships(deps, auth),
    deps.registry.accountClinics(),
  ]);
  const clinics = new Map(records.map((c) => [c.id, c]));
  return {
    userId: auth.user.id,
    displayName: auth.user.displayName,
    phoneMasked: maskPhone(auth.user.phone),
    roles: auth.session.roles,
    activeRole: auth.role,
    memberships: memberships
      .filter((m) => clinics.has(m.clinicId))
      .map((m) => ({
        clinicId: m.clinicId,
        clinicName: clinics.get(m.clinicId)!.name,
        role: m.role,
        branchIds: m.branchIds,
      })),
    consentAcceptedAt: auth.user.consentAcceptedAt?.toISOString() ?? null,
    demo: deps.config.authProvider === "demo",
  };
}

export async function audit(
  deps: GatewayDeps,
  auth: AuthContext | null,
  action: string,
  extra: { clinicId?: string; entity?: string; entityId?: string | number } = {},
): Promise<void> {
  await deps.storage.audit.append({
    userId: auth?.user.id ?? null,
    role: auth?.role ?? null,
    action,
    clinicId: extra.clinicId ?? null,
    entity: extra.entity ?? null,
    entityId: extra.entityId === undefined ? null : String(extra.entityId),
    at: new Date(),
  });
}
