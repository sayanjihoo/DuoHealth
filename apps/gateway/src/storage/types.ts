import type {
  CapabilityMap,
  ClinicSource,
  NotificationEvent,
  Role,
  WaitlistPreferences,
} from "@mydoc/shared";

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
  /** Explicit /patientsources id, or null to use the only source of the subscriber. */
  patientSourceId: number | null;
  /** /countries id used as `country_id` by default (Kazakhstan) */
  defaultCountryId: number;
  /** MyDoc /branches has no addresses — they live here, keyed by branch id */
  branchesMeta: Record<string, { address: string | null; phone?: string | undefined }>;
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
  /**
   * patient role: how the card was linked. "iin" — found by the account's IIN at login;
   * "booking" — created or confirmed (same phone) at the first booking in the app. Login keeps
   * "booking" links: they are not found by the account's IIN.
   */
  linkedBy?: "iin" | "booking" | "phone";
}

export interface SessionRecord {
  id: string;
  userId: string;
  /** Roles proven at login. Switching never adds a role. */
  roles: Role[];
  activeRole: Role;
  refreshTokenHash: string;
  generation: number;
  expiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date;
  revokedAt: Date | null;
  deviceInfo: string | null;
}

export interface SessionRotation {
  expectedGeneration: number;
  expectedHash: string;
  nextHash: string;
  at: Date;
  expiresAt: Date;
  role: Role;
}

export const REFRESH_REPLAY_HISTORY_LIMIT = 8;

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
  appointmentId: number | null;
  /** Present on reservations created by the gateway before sending the write to MyDoc. */
  attemptId?: string;
  startedAt?: Date;
  operation?: "existing" | "first";
  /** First booking (scenario B): the card the visit was booked on and whether it was linked. */
  patientId?: number;
  linked?: boolean;
  expiresAt: Date;
}

/**
 * In-app inbox. Texts are neutral (ТЗ 10: no medical details): what happened, clinic, date and
 * time — never the patient's name, service or doctor. The app opens the details on demand.
 */
export type InboxKind = NotificationEvent;

export interface InboxItem {
  id: string;
  userId: string;
  role: Role;
  clinicId: string;
  kind: InboxKind;
  title: string;
  body: string;
  appointmentId: number | null;
  offerId: string | null;
  /** Day and start of the visit the event is about, MyDoc time */
  day: string | null;
  time: string | null;
  createdAt: Date;
  readAt: Date | null;
}

/** Waitlist (extra task of the case, AGENTS.md §11). Ids only — no medical data. */
export interface WaitlistSubscription {
  id: string;
  userId: string;
  clinicId: string;
  branchId: number;
  doctorId: number;
  serviceIds: number[];
  dateFrom: string;
  dateTo: string;
  preferences?: WaitlistPreferences | undefined;
  /** "Хочу раньше": the visit to move; offers must start before it */
  appointmentId: number | null;
  appointmentStart: string | null;
  status: "active" | "fulfilled" | "cancelled" | "expired";
  createdAt: Date;
}

export interface WaitlistOffer {
  id: string;
  subscriptionId: string;
  clinicId: string;
  day: string;
  time: string;
  sentAt: Date;
  outcome: "sent" | "booked" | "taken";
  acceptedAt?: Date | null;
  bookedAppointmentId?: number | null;
  releasedAt?: Date | null;
  bookedAt?: Date | null;
}

/**
 * A phone that receives push for one session (ТЗ 8.2). Holds only the Expo push token: logout,
 * an expired session or "DeviceNotRegistered" from Expo removes it.
 */
export interface DeviceRecord {
  id: string;
  userId: string;
  sessionId: string;
  expoPushToken: string;
  platform: "ios" | "android";
  createdAt: Date;
  lastSeenAt: Date;
}

/** Explicit push choices of a user per role; events not listed follow NOTIFICATION_MATRIX. */
export type PushPreferences = Partial<Record<NotificationEvent, boolean>>;

export interface Storage {
  readonly kind: "memory" | "postgres";
  ready(): Promise<boolean>;
  clinics: {
    list(): Promise<ClinicRecord[]>;
    get(id: string): Promise<ClinicRecord | null>;
    upsert(record: ClinicRecord, guard?: { expectedToken: string | null }): Promise<boolean>;
  };
  users: {
    findByPhone(phone: string): Promise<AppUser | null>;
    findById(id: string): Promise<AppUser | null>;
    create(input: { phone: string; displayName: string }): Promise<AppUser>;
    update(id: string, patch: Partial<Omit<AppUser, "id" | "createdAt">>): Promise<AppUser>;
  };
  memberships: {
    listByUser(userId: string, role?: Role): Promise<MembershipRecord[]>;
    /** Who in our app is this MyDoc patient / doctor of the clinic (for inbox and waitlist) */
    findByMyDocId(clinicId: string, role: Role, mydocId: number): Promise<MembershipRecord[]>;
    replaceForRole(userId: string, role: Role, memberships: MembershipRecord[]): Promise<void>;
  };
  sessions: {
    create(record: SessionRecord): Promise<void>;
    get(id: string): Promise<SessionRecord | null>;
    listActive(userId: string, at: Date): Promise<SessionRecord[]>;
    rotate(id: string, rotation: SessionRotation): Promise<SessionRecord | null>;
    revokeReused(id: string, hash: string, at: Date): Promise<boolean>;
    revoke(id: string, at: Date): Promise<void>;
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
    claim(record: IdempotencyRecord): Promise<boolean>;
    resolve(record: IdempotencyRecord, appointmentId: number, patientId: number): Promise<boolean>;
    release(record: IdempotencyRecord): Promise<void>;
  };
  inbox: {
    add(item: InboxItem): Promise<void>;
    list(userId: string, role: Role, limit: number): Promise<InboxItem[]>;
    markRead(userId: string, role: Role, ids: string[] | "all", at: Date): Promise<void>;
  };
  attendance: {
    get(userId: string, clinicId: string, appointmentId: number): Promise<string | null>;
    confirm(
      userId: string,
      clinicId: string,
      appointmentId: number,
      revision: string,
    ): Promise<void>;
  };
  waitlist: {
    create(sub: WaitlistSubscription): Promise<void>;
    get(id: string): Promise<WaitlistSubscription | null>;
    update(id: string, patch: Partial<Omit<WaitlistSubscription, "id" | "userId">>): Promise<void>;
    listByUser(userId: string): Promise<WaitlistSubscription[]>;
    listActive(clinicId: string): Promise<WaitlistSubscription[]>;
    addOffer(offer: WaitlistOffer): Promise<void>;
    getOffer(id: string): Promise<WaitlistOffer | null>;
    updateOffer(id: string, patch: Partial<Pick<WaitlistOffer, "outcome">>): Promise<void>;
    markAccepted(id: string, at: Date): Promise<void>;
    finishOffer(id: string, appointmentId: number, at: Date): Promise<void>;
    latestOffer(clinicIds: string[], from: Date, to: Date): Promise<WaitlistOffer | null>;
    offersOf(subscriptionId: string): Promise<WaitlistOffer[]>;
    stats(
      clinicIds: string[],
      from: Date,
      to: Date,
    ): Promise<{
      subscriptions: number;
      offersSent: number;
      offersAccepted: number;
      slotsFilled: number;
      offersExpired: number;
      medianTimeToBookSeconds: number | null;
    }>;
  };
  devices: {
    /** One token = one phone = one session: registering a known token moves it to this session. */
    upsert(record: DeviceRecord): Promise<DeviceRecord>;
    get(id: string): Promise<DeviceRecord | null>;
    listByUser(userId: string): Promise<DeviceRecord[]>;
    countBySession(sessionId: string): Promise<number>;
    remove(id: string): Promise<void>;
    removeBySession(sessionId: string): Promise<void>;
  };
  pushPreferences: {
    get(userId: string, role: Role): Promise<PushPreferences>;
    set(userId: string, role: Role, values: PushPreferences): Promise<void>;
  };
  syncCursors: {
    get(clinicId: string): Promise<number | null>;
    set(clinicId: string, lastLogId: number): Promise<void>;
  };
  /** Named JSON blobs: the demo server keeps the state of the demo MIS here between restarts. */
  snapshots: {
    get(name: string): Promise<{ data: unknown; savedAt: Date } | null>;
    put(name: string, data: unknown): Promise<void>;
  };
  /**
   * Forget what the gateway keeps about one clinic's visits: inbox, waitlist, idempotency keys,
   * sync cursor and cards linked at a first booking. Demo only — for a demo MIS that starts again
   * from a fresh seed, whose visit and patient ids the old rows would point at by mistake.
   */
  resetClinic(clinicId: string): Promise<void>;
}
