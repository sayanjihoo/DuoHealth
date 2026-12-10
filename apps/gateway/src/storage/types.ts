import type { CapabilityMap, ClinicSource, Role } from "@mydoc/shared";

/**
 * The gateway stores NO medical data: only clinic connection settings, users (phone), memberships
 * (links to MyDoc ids), sessions and audit facts. Records, visits and payments pass through.
 */

export interface ClinicRecord {
  id: string;
  name: string;
  city: string | null;
  source: ClinicSource;
  /** e.g. https://api.my-doc.kz/api */
  baseUrl: string;
  /** AES-256-GCM sealed subscriber token — see lib/crypto.ts */
  encryptedToken: string;
  capabilities: CapabilityMap;
  /** /patientsources id used as `source` when booking from the app */
  patientSourceId: number;
  /** /countries id used as `country_id` by default (Kazakhstan) */
  defaultCountryId: number;
  /** MyDoc /branches has no addresses — they live here, keyed by branch id */
  branchesMeta: Record<string, { address: string | null }>;
  /** Grid step for start times inside availability windows */
  slotStepMin: number;
  createdAt: Date;
}

export interface AppUser {
  id: string;
  /** normalised, e.g. 77000000001 */
  phone: string;
  displayName: string;
  consentVersion: string | null;
  consentAcceptedAt: Date | null;
  createdAt: Date;
}

export interface MembershipRecord {
  userId: string;
  role: Role;
  clinicId: string;
  /** patient role: MyDoc patient id in this clinic */
  mydocPatientId: number | null;
  /** doctor role: MyDoc user (master) id in this clinic */
  mydocUserId: number | null;
  /** empty = every branch of the clinic */
  branchIds: number[];
  linkedAt: Date;
}

export interface SessionRecord {
  id: string;
  userId: string;
  /** Roles proven at login. Switching never adds a role. */
  roles: Role[];
  activeRole: Role;
  refreshTokenHash: string;
  expiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date;
  revokedAt: Date | null;
  deviceInfo: string | null;
}

export interface DoctorClinicAccess {
  clinicId: string;
  mydocUserId: number;
  branchIds: number[];
}

/** DEMO mode only: synthetic accounts standing in for MyDoc auth, which has no API method yet. */
export interface DemoCredential {
  phone: string;
  passwordHash: string;
  displayName: string;
  patientIin: string | null;
  doctorClinics: DoctorClinicAccess[];
  otpEnabled: boolean;
}

export interface AuditEntry {
  userId: string | null;
  role: Role | null;
  action: string;
  clinicId: string | null;
  entity: string | null;
  entityId: string | null;
  at: Date;
}

/**
 * Result of a create-appointment call, keyed by the app's Idempotency-Key: a repeated tap or a
 * network retry returns the same appointment instead of booking twice (ТЗ 9.2). Holds only ids.
 */
export interface IdempotencyRecord {
  userId: string;
  key: string;
  /** Hash of the request body: the same key with another body is a CONFLICT. */
  requestHash: string;
  clinicId: string;
  appointmentId: number;
  expiresAt: Date;
}

export interface Storage {
  readonly kind: "memory" | "postgres";
  clinics: {
    list(): Promise<ClinicRecord[]>;
    get(id: string): Promise<ClinicRecord | null>;
    upsert(record: ClinicRecord): Promise<void>;
  };
  users: {
    findByPhone(phone: string): Promise<AppUser | null>;
    findById(id: string): Promise<AppUser | null>;
    create(input: { phone: string; displayName: string }): Promise<AppUser>;
    update(id: string, patch: Partial<Omit<AppUser, "id" | "createdAt">>): Promise<AppUser>;
  };
  memberships: {
    listByUser(userId: string, role?: Role): Promise<MembershipRecord[]>;
    replaceForRole(userId: string, role: Role, memberships: MembershipRecord[]): Promise<void>;
  };
  sessions: {
    create(record: SessionRecord): Promise<void>;
    get(id: string): Promise<SessionRecord | null>;
    update(id: string, patch: Partial<Omit<SessionRecord, "id" | "userId">>): Promise<void>;
  };
  demoCredentials: {
    findByPhone(phone: string): Promise<DemoCredential | null>;
    upsert(credential: DemoCredential): Promise<void>;
  };
  audit: {
    append(entry: AuditEntry): Promise<void>;
    recent(limit: number): Promise<AuditEntry[]>;
  };
  idempotency: {
    get(userId: string, key: string): Promise<IdempotencyRecord | null>;
    put(record: IdempotencyRecord): Promise<void>;
  };
}
