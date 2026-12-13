import { randomUUID } from "node:crypto";
import pg from "pg";
import {
  MYDOC_UTC_OFFSET_MINUTES,
  WAITLIST_OFFER_LEAD_MS,
  WAITLIST_OFFER_TTL_MS,
} from "@mydoc/shared";
import { REFRESH_REPLAY_HISTORY_LIMIT } from "./types";
import type {
  AppUser,
  AuditEntry,
  ClinicRecord,
  DemoCredential,
  DeviceRecord,
  IdempotencyRecord,
  InboxItem,
  MembershipRecord,
  SessionRecord,
  Storage,
  WaitlistOffer,
  WaitlistSubscription,
} from "./types";

/**
 * PostgreSQL storage (STORAGE=postgres). Same contract as the memory storage: no medical data —
 * clinic connections (tokens sealed with AES-256-GCM), users (phone), links to MyDoc ids,
 * sessions, audit facts, inbox lines, waitlist ids, push tokens, sync cursors.
 * The schema is created and upgraded at start by numbered migrations under an advisory lock, so
 * two instances starting together do not race.
 */

type Queryable = Pick<pg.Pool, "query">;
/** A row as node-postgres returns it; mappers below give it the storage types. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
create table clinics (
  id text primary key,
  name text not null,
  city text,
  source text not null,
  base_url text not null,
  encrypted_token text not null,
  capabilities jsonb not null,
  patient_source_id integer not null,
  default_country_id integer not null,
  branches_meta jsonb not null,
  slot_step_min integer not null,
  created_at timestamptz not null
);
create table users (
  id text primary key,
  phone text not null unique,
  display_name text not null,
  consent_version text,
  consent_accepted_at timestamptz,
  created_at timestamptz not null
);
create table memberships (
  seq bigserial primary key,
  user_id text not null references users(id) on delete cascade,
  role text not null,
  clinic_id text not null,
  mydoc_patient_id integer,
  mydoc_user_id integer,
  branch_ids integer[] not null default '{}',
  linked_at timestamptz not null,
  linked_by text
);
create index memberships_user on memberships (user_id, role);
create index memberships_mydoc on memberships (clinic_id, role, mydoc_patient_id, mydoc_user_id);
create table sessions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  roles text[] not null,
  active_role text not null,
  refresh_token_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null,
  last_used_at timestamptz not null,
  revoked_at timestamptz,
  device_info text
);
create index sessions_user on sessions (user_id);
create table demo_credentials (
  phone text primary key,
  password_hash text not null,
  display_name text not null,
  patient_iin text,
  doctor_clinics jsonb not null,
  otp_enabled boolean not null
);
create table audit (
  seq bigserial primary key,
  user_id text,
  role text,
  action text not null,
  clinic_id text,
  entity text,
  entity_id text,
  at timestamptz not null
);
create index audit_at on audit (at);
create table idempotency (
  user_id text not null,
  key text not null,
  request_hash text not null,
  clinic_id text not null,
  appointment_id integer not null,
  patient_id integer,
  linked boolean,
  expires_at timestamptz not null,
  primary key (user_id, key)
);
create index idempotency_expires on idempotency (expires_at);
create table inbox (
  seq bigserial primary key,
  id text not null unique,
  user_id text not null,
  role text not null,
  clinic_id text not null,
  kind text not null,
  title text not null,
  body text not null,
  appointment_id integer,
  offer_id text,
  day text,
  time text,
  created_at timestamptz not null,
  read_at timestamptz
);
create index inbox_user on inbox (user_id, role, seq desc);
create table waitlist_subscriptions (
  id text primary key,
  user_id text not null,
  clinic_id text not null,
  branch_id integer not null,
  doctor_id integer not null,
  service_ids integer[] not null,
  date_from text not null,
  date_to text not null,
  appointment_id integer,
  appointment_start text,
  status text not null,
  created_at timestamptz not null
);
create index waitlist_active on waitlist_subscriptions (clinic_id, status, created_at);
create index waitlist_user on waitlist_subscriptions (user_id, created_at desc);
create table waitlist_offers (
  id text primary key,
  subscription_id text not null,
  clinic_id text not null,
  day text not null,
  time text not null,
  sent_at timestamptz not null,
  outcome text not null
);
create index waitlist_offers_sub on waitlist_offers (subscription_id, sent_at desc);
create table devices (
  id text primary key,
  user_id text not null,
  session_id text not null,
  expo_push_token text not null unique,
  platform text not null,
  created_at timestamptz not null,
  last_seen_at timestamptz not null
);
create index devices_user on devices (user_id);
create index devices_session on devices (session_id);
create table push_preferences (
  user_id text not null,
  role text not null,
  prefs jsonb not null,
  primary key (user_id, role)
);
create table sync_cursors (
  clinic_id text primary key,
  last_log_id bigint not null
);
create table snapshots (
  name text primary key,
  data jsonb not null,
  saved_at timestamptz not null
);`,
  },
  {
    version: 2,
    sql: "alter table clinics alter column patient_source_id drop not null;",
  },
  {
    version: 3,
    sql: `alter table waitlist_subscriptions add column preferences jsonb;
          alter table waitlist_offers add column accepted_at timestamptz,
            add column booked_appointment_id integer;
          create index waitlist_offers_report on waitlist_offers (clinic_id, sent_at);`,
  },
  {
    version: 4,
    sql: `alter table idempotency alter column appointment_id drop not null,
            add column attempt_id text,
            add column started_at timestamptz,
            add column operation text;`,
  },
  {
    version: 5,
    sql: `create table appointment_attendance (
            user_id text not null,
            clinic_id text not null,
            appointment_id integer not null,
            revision text not null,
            primary key (user_id, clinic_id, appointment_id)
          );
          alter table waitlist_offers add column booked_at timestamptz;`,
  },
  { version: 6, sql: "alter table waitlist_offers add column released_at timestamptz" },
  {
    version: 7,
    sql: `alter table sessions add column generation integer not null default 0,
            add column used_refresh_hashes text[] not null default '{}';`,
  },
  {
    version: 8,
    sql: `create table gateway_environment (
            singleton boolean primary key default true check (singleton),
            profile text not null check (profile in ('demo', 'staging', 'production'))
          );`,
  },
];

/** Applies pending migrations once, under a transaction-scoped advisory lock. */
export async function migrate(pool: pg.Pool): Promise<number[]> {
  const client = await pool.connect();
  const applied: number[] = [];
  try {
    await client.query("begin");
    await client.query("set local lock_timeout = '10s'");
    await client.query("set local statement_timeout = '60s'");
    await client.query("select pg_advisory_xact_lock(724519001)");
    await client.query(
      "create table if not exists schema_migrations (version integer primary key, applied_at timestamptz not null default now())",
    );
    const done = new Set(
      (await client.query<{ version: number }>("select version from schema_migrations")).rows.map(
        (r) => r.version,
      ),
    );
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      await client.query(m.sql);
      await client.query("insert into schema_migrations (version) values ($1)", [m.version]);
      applied.push(m.version);
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  return applied;
}

// ---------- row mappers ----------

const clinicFrom = (r: Row): ClinicRecord => ({
  id: r.id,
  name: r.name,
  city: r.city,
  source: r.source,
  baseUrl: r.base_url,
  encryptedToken: r.encrypted_token,
  capabilities: r.capabilities,
  patientSourceId: r.patient_source_id,
  defaultCountryId: r.default_country_id,
  branchesMeta: r.branches_meta,
  slotStepMin: r.slot_step_min,
  createdAt: r.created_at,
});

const userFrom = (r: Row): AppUser => ({
  id: r.id,
  phone: r.phone,
  displayName: r.display_name,
  consentVersion: r.consent_version,
  consentAcceptedAt: r.consent_accepted_at,
  createdAt: r.created_at,
});

const membershipFrom = (r: Row): MembershipRecord => ({
  userId: r.user_id,
  role: r.role,
  clinicId: r.clinic_id,
  mydocPatientId: r.mydoc_patient_id,
  mydocUserId: r.mydoc_user_id,
  branchIds: r.branch_ids,
  linkedAt: r.linked_at,
  ...(r.linked_by ? { linkedBy: r.linked_by } : {}),
});

const sessionFrom = (r: Row): SessionRecord => ({
  id: r.id,
  userId: r.user_id,
  roles: r.roles,
  activeRole: r.active_role,
  refreshTokenHash: r.refresh_token_hash,
  generation: r.generation,
  expiresAt: r.expires_at,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
  deviceInfo: r.device_info,
});

const inboxFrom = (r: Row): InboxItem => ({
  id: r.id,
  userId: r.user_id,
  role: r.role,
  clinicId: r.clinic_id,
  kind: r.kind,
  title: r.title,
  body: r.body,
  appointmentId: r.appointment_id,
  offerId: r.offer_id,
  day: r.day,
  time: r.time,
  createdAt: r.created_at,
  readAt: r.read_at,
});

const subFrom = (r: Row): WaitlistSubscription => ({
  id: r.id,
  userId: r.user_id,
  clinicId: r.clinic_id,
  branchId: r.branch_id,
  doctorId: r.doctor_id,
  serviceIds: r.service_ids,
  dateFrom: r.date_from,
  dateTo: r.date_to,
  preferences: r.preferences ?? undefined,
  appointmentId: r.appointment_id,
  appointmentStart: r.appointment_start,
  status: r.status,
  createdAt: r.created_at,
});

const offerFrom = (r: Row): WaitlistOffer => ({
  id: r.id,
  subscriptionId: r.subscription_id,
  clinicId: r.clinic_id,
  day: r.day,
  time: r.time,
  sentAt: r.sent_at,
  outcome: r.outcome,
  acceptedAt: r.accepted_at,
  bookedAppointmentId: r.booked_appointment_id,
  releasedAt: r.released_at,
  bookedAt: r.booked_at,
});

const deviceFrom = (r: Row): DeviceRecord => ({
  id: r.id,
  userId: r.user_id,
  sessionId: r.session_id,
  expoPushToken: r.expo_push_token,
  platform: r.platform,
  createdAt: r.created_at,
  lastSeenAt: r.last_seen_at,
});

/**
 * `update table set …` from a partial record: only known keys, each mapped to its column. Keys
 * outside the map are ignored, so a patch can never write an arbitrary column.
 */
async function patchRow(
  db: Queryable,
  table: string,
  columns: Record<string, string>,
  id: { column: string; value: unknown },
  patch: Record<string, unknown>,
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(patch)) {
    const column = columns[key];
    if (!column || value === undefined) continue;
    values.push(value);
    sets.push(`${column} = $${values.length}`);
  }
  if (!sets.length) return;
  values.push(id.value);
  await db.query(
    `update ${table} set ${sets.join(", ")} where ${id.column} = $${values.length}`,
    values,
  );
}

const USER_COLUMNS = {
  phone: "phone",
  displayName: "display_name",
  consentVersion: "consent_version",
  consentAcceptedAt: "consent_accepted_at",
};
const SUB_COLUMNS = {
  clinicId: "clinic_id",
  branchId: "branch_id",
  doctorId: "doctor_id",
  serviceIds: "service_ids",
  dateFrom: "date_from",
  dateTo: "date_to",
  appointmentId: "appointment_id",
  appointmentStart: "appointment_start",
  status: "status",
  createdAt: "created_at",
};

export interface PostgresStorage extends Storage {
  readonly pool: pg.Pool;
  close(): Promise<void>;
}

export type PersistedProfile = "demo" | "staging" | "production";

/** Only an operator with migration privileges may bind an unbound database. */
export async function bindDeploymentProfile(db: Queryable, profile: PersistedProfile) {
  await db.query(
    `insert into gateway_environment (profile)
       select $1 where not exists (
         select 1 from clinics where source <> case when $1 = 'demo' then 'mock' else 'mydoc' end
       ) and ($1 = 'demo' or not exists (select 1 from demo_credentials))
       on conflict (singleton) do nothing`,
    [profile],
  );
  const result = await db.query<{ profile: string }>("select profile from gateway_environment");
  if (result.rows[0]?.profile !== profile)
    throw new Error("Database belongs to another deployment profile");
}

export interface PostgresOptions {
  deploymentProfile?: PersistedProfile;
  connectionString: string;
  /** Tests: a schema of their own (created if missing), so runs never see each other's rows. */
  schema?: string;
  max?: number;
  migrateOnStart?: boolean;
  /** Tries to reach the server on startup: a fresh container may start before the database. */
  connectAttempts?: number;
}

/** Network errors and "the database is starting up" are worth waiting for; wrong password is not. */
const TRANSIENT_CONNECT_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "57P03",
]);

async function withConnectRetry<T>(attempts: number, run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (attempt >= attempts || typeof code !== "string" || !TRANSIENT_CONNECT_CODES.has(code)) {
        throw error;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(500 * 2 ** (attempt - 1), 5_000)),
      );
    }
  }
}

export async function createPostgresStorage(options: PostgresOptions): Promise<PostgresStorage> {
  if (options.schema && !/^[a-z_][a-z0-9_]{0,62}$/.test(options.schema)) {
    throw new Error("Invalid schema name");
  }
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    max: options.max ?? 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 2_500,
    ...(options.schema ? { options: `-c search_path=${options.schema}` } : {}),
  });
  const schemaIsCurrent = async () => {
    const query = { text: "select version from schema_migrations", query_timeout: 1_500 };
    const result = await pool.query<{ version: number }>(query);
    const applied = new Set(result.rows.map((row) => row.version));
    if (!MIGRATIONS.every(({ version }) => applied.has(version))) return false;
    if (!options.deploymentProfile) return true;
    const bindingQuery = {
      text: "select profile from gateway_environment",
      query_timeout: 1_500,
    };
    const binding = await pool.query<{ profile: string }>(bindingQuery);
    return binding.rows[0]?.profile === options.deploymentProfile;
  };
  // An idle client losing its connection must not crash the process; the next query reconnects.
  pool.on("error", () => undefined);
  try {
    await withConnectRetry(options.connectAttempts ?? 8, async () => {
      if (options.migrateOnStart !== false) {
        if (options.schema) await pool.query(`create schema if not exists ${options.schema}`);
        await migrate(pool);
        if (options.deploymentProfile) await bindDeploymentProfile(pool, options.deploymentProfile);
      } else if (!(await schemaIsCurrent())) {
        throw new Error("Database schema requires migration");
      }
    });
  } catch (error) {
    await pool.end().catch(() => undefined);
    throw error;
  }
  const db: Queryable = pool;

  const one = async <T>(sql: string, values: unknown[], map: (r: Row) => T): Promise<T | null> => {
    const res = await db.query(sql, values);
    return res.rows[0] ? map(res.rows[0]) : null;
  };
  const many = async <T>(sql: string, values: unknown[], map: (r: Row) => T): Promise<T[]> =>
    (await db.query(sql, values)).rows.map(map);

  return {
    kind: "postgres",
    ready: () => schemaIsCurrent().catch(() => false),
    pool,
    close: () => pool.end(),

    clinics: {
      list: async () =>
        (await many("select * from clinics", [], clinicFrom)).sort((a, b) =>
          a.name.localeCompare(b.name, "ru"),
        ),
      get: (id) => one("select * from clinics where id = $1", [id], clinicFrom),
      upsert: async (c, guard) => {
        const result = await db.query(
          `insert into clinics (id, name, city, source, base_url, encrypted_token, capabilities,
             patient_source_id, default_country_id, branches_meta, slot_step_min, created_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           on conflict (id) do update set name = excluded.name, city = excluded.city,
             source = excluded.source, base_url = excluded.base_url,
             encrypted_token = excluded.encrypted_token, capabilities = excluded.capabilities,
             patient_source_id = excluded.patient_source_id,
             default_country_id = excluded.default_country_id,
             branches_meta = excluded.branches_meta, slot_step_min = excluded.slot_step_min
           where not $13::boolean or clinics.encrypted_token = $14::text`,
          [
            c.id,
            c.name,
            c.city,
            c.source,
            c.baseUrl,
            c.encryptedToken,
            JSON.stringify(c.capabilities),
            c.patientSourceId,
            c.defaultCountryId,
            JSON.stringify(c.branchesMeta),
            c.slotStepMin,
            c.createdAt,
            guard !== undefined,
            guard?.expectedToken ?? null,
          ],
        );
        return result.rowCount === 1;
      },
    },

    users: {
      findByPhone: (phone) => one("select * from users where phone = $1", [phone], userFrom),
      findById: (id) => one("select * from users where id = $1", [id], userFrom),
      create: async ({ phone, displayName }) => {
        // Two first logins of one phone at once: the second gets the row the first created.
        const user = await one(
          `insert into users (id, phone, display_name, created_at) values ($1, $2, $3, now())
           on conflict (phone) do nothing returning *`,
          [randomUUID(), phone, displayName],
          userFrom,
        );
        return user ?? (await one("select * from users where phone = $1", [phone], userFrom))!;
      },
      update: async (id, patch) => {
        await patchRow(db, "users", USER_COLUMNS, { column: "id", value: id }, patch);
        const user = await one("select * from users where id = $1", [id], userFrom);
        if (!user) throw new Error(`User ${id} not found`);
        return user;
      },
    },

    memberships: {
      listByUser: (userId, role) =>
        role === undefined
          ? many(
              "select * from memberships where user_id = $1 order by seq",
              [userId],
              membershipFrom,
            )
          : many(
              "select * from memberships where user_id = $1 and role = $2 order by seq",
              [userId, role],
              membershipFrom,
            ),
      findByMyDocId: (clinicId, role, mydocId) =>
        many(
          `select * from memberships where clinic_id = $1 and role = $2 and
             (case when $2 = 'patient' then mydoc_patient_id else mydoc_user_id end) = $3
           order by seq`,
          [clinicId, role, mydocId],
          membershipFrom,
        ),
      replaceForRole: async (userId, role, next) => {
        const client = await pool.connect();
        try {
          await client.query("begin");
          await client.query("delete from memberships where user_id = $1 and role = $2", [
            userId,
            role,
          ]);
          for (const m of next) {
            await client.query(
              `insert into memberships (user_id, role, clinic_id, mydoc_patient_id, mydoc_user_id,
                 branch_ids, linked_at, linked_by) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [
                m.userId,
                m.role,
                m.clinicId,
                m.mydocPatientId,
                m.mydocUserId,
                m.branchIds,
                m.linkedAt,
                m.linkedBy ?? null,
              ],
            );
          }
          await client.query("commit");
        } catch (error) {
          await client.query("rollback").catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      },
    },

    sessions: {
      create: async (s) => {
        await db.query(
          `insert into sessions (id, user_id, roles, active_role, refresh_token_hash, expires_at,
             created_at, last_used_at, revoked_at, device_info, generation)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            s.id,
            s.userId,
            s.roles,
            s.activeRole,
            s.refreshTokenHash,
            s.expiresAt,
            s.createdAt,
            s.lastUsedAt,
            s.revokedAt,
            s.deviceInfo,
            s.generation,
          ],
        );
      },
      get: (id) => one("select * from sessions where id = $1", [id], sessionFrom),
      listActive: (userId, at) =>
        many(
          `select * from sessions where user_id = $1 and revoked_at is null and expires_at > $2
          order by last_used_at desc`,
          [userId, at],
          sessionFrom,
        ),
      rotate: (id, r) =>
        one(
          `update sessions
              set used_refresh_hashes = (array_prepend(refresh_token_hash, used_refresh_hashes))[1:$8],
                  refresh_token_hash = $4, generation = generation + 1,
                  last_used_at = $5, expires_at = $6, active_role = $7
            where id = $1 and generation = $2 and refresh_token_hash = $3
              and revoked_at is null and expires_at > $5 and $7 = any(roles)
          returning *`,
          [
            id,
            r.expectedGeneration,
            r.expectedHash,
            r.nextHash,
            r.at,
            r.expiresAt,
            r.role,
            REFRESH_REPLAY_HISTORY_LIMIT,
          ],
          sessionFrom,
        ),
      revokeReused: async (id, hash, at) =>
        (
          await db.query(
            `update sessions set revoked_at = $3
            where id = $1 and $2 = any(used_refresh_hashes)
              and revoked_at is null and expires_at > $3`,
            [id, hash, at],
          )
        ).rowCount === 1,
      revoke: async (id, at) => {
        await db.query("update sessions set revoked_at = $2 where id = $1 and revoked_at is null", [
          id,
          at,
        ]);
      },
    },

    demoCredentials: {
      findByPhone: (phone) =>
        one("select * from demo_credentials where phone = $1", [phone], (r): DemoCredential => ({
          phone: r.phone,
          passwordHash: r.password_hash,
          displayName: r.display_name,
          patientIin: r.patient_iin,
          doctorClinics: r.doctor_clinics,
          otpEnabled: r.otp_enabled,
        })),
      upsert: async (c) => {
        await db.query(
          `insert into demo_credentials (phone, password_hash, display_name, patient_iin,
             doctor_clinics, otp_enabled) values ($1,$2,$3,$4,$5,$6)
           on conflict (phone) do update set password_hash = excluded.password_hash,
             display_name = excluded.display_name, patient_iin = excluded.patient_iin,
             doctor_clinics = excluded.doctor_clinics, otp_enabled = excluded.otp_enabled`,
          [
            c.phone,
            c.passwordHash,
            c.displayName,
            c.patientIin,
            JSON.stringify(c.doctorClinics),
            c.otpEnabled,
          ],
        );
      },
    },

    audit: {
      append: async (e) => {
        await db.query(
          `insert into audit (user_id, role, action, clinic_id, entity, entity_id, at)
           values ($1,$2,$3,$4,$5,$6,$7)`,
          [e.userId, e.role, e.action, e.clinicId, e.entity, e.entityId, e.at],
        );
      },
      recent: (limit) =>
        many("select * from audit order by seq desc limit $1", [limit], (r): AuditEntry => ({
          userId: r.user_id,
          role: r.role,
          action: r.action,
          clinicId: r.clinic_id,
          entity: r.entity,
          entityId: r.entity_id,
          at: r.at,
        })),
    },

    idempotency: {
      get: (userId, key) =>
        one(
          "select * from idempotency where user_id = $1 and key = $2 and expires_at > $3",
          [userId, key, new Date()],
          (r): IdempotencyRecord => ({
            userId: r.user_id,
            key: r.key,
            requestHash: r.request_hash,
            clinicId: r.clinic_id,
            appointmentId: r.appointment_id,
            ...(r.attempt_id !== null ? { attemptId: r.attempt_id } : {}),
            ...(r.started_at !== null ? { startedAt: r.started_at } : {}),
            ...(r.operation !== null ? { operation: r.operation } : {}),
            ...(r.patient_id !== null ? { patientId: r.patient_id } : {}),
            ...(r.linked !== null ? { linked: r.linked } : {}),
            expiresAt: r.expires_at,
          }),
        ),
      put: async (r) => {
        await db.query("delete from idempotency where expires_at <= $1", [new Date()]);
        await db.query(
          `insert into idempotency (user_id, key, request_hash, clinic_id, appointment_id,
             patient_id, linked, expires_at) values ($1,$2,$3,$4,$5,$6,$7,$8)
           on conflict (user_id, key) do update set request_hash = excluded.request_hash,
             clinic_id = excluded.clinic_id, appointment_id = excluded.appointment_id,
             patient_id = excluded.patient_id, linked = excluded.linked,
             expires_at = excluded.expires_at`,
          [
            r.userId,
            r.key,
            r.requestHash,
            r.clinicId,
            r.appointmentId,
            r.patientId ?? null,
            r.linked ?? null,
            r.expiresAt,
          ],
        );
      },
      claim: async (r) => {
        await db.query("delete from idempotency where expires_at <= now()");
        const claimed = await db.query(
          `insert into idempotency (user_id, key, request_hash, clinic_id, patient_id,
             expires_at, attempt_id, started_at, operation)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (user_id, key) do nothing`,
          [
            r.userId,
            r.key,
            r.requestHash,
            r.clinicId,
            r.patientId ?? null,
            r.expiresAt,
            r.attemptId,
            r.startedAt,
            r.operation,
          ],
        );
        return claimed.rowCount === 1;
      },
      resolve: async (r, appointmentId, patientId) => {
        const result = await db.query(
          `update idempotency set appointment_id = $4, patient_id = $5
           where user_id = $1 and key = $2 and attempt_id = $3 and appointment_id is null`,
          [r.userId, r.key, r.attemptId, appointmentId, patientId],
        );
        return result.rowCount === 1;
      },
      release: async (r) => {
        await db.query(
          `delete from idempotency where user_id = $1 and key = $2
           and attempt_id = $3 and appointment_id is null`,
          [r.userId, r.key, r.attemptId],
        );
      },
    },

    inbox: {
      add: async (i) => {
        await db.query(
          `insert into inbox (id, user_id, role, clinic_id, kind, title, body, appointment_id,
             offer_id, day, time, created_at, read_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            i.id,
            i.userId,
            i.role,
            i.clinicId,
            i.kind,
            i.title,
            i.body,
            i.appointmentId,
            i.offerId,
            i.day,
            i.time,
            i.createdAt,
            i.readAt,
          ],
        );
      },
      list: (userId, role, limit) =>
        many(
          "select * from inbox where user_id = $1 and role = $2 order by seq desc limit $3",
          [userId, role, limit],
          inboxFrom,
        ),
      markRead: async (userId, role, ids, at) => {
        if (ids === "all") {
          await db.query(
            "update inbox set read_at = $3 where user_id = $1 and role = $2 and read_at is null",
            [userId, role, at],
          );
        } else if (ids.length) {
          await db.query(
            `update inbox set read_at = $3
             where user_id = $1 and role = $2 and read_at is null and id = any($4)`,
            [userId, role, at, ids],
          );
        }
      },
    },

    attendance: {
      get: (userId, clinicId, appointmentId) =>
        one(
          "select revision from appointment_attendance where user_id = $1 and clinic_id = $2 and appointment_id = $3",
          [userId, clinicId, appointmentId],
          (row) => row.revision as string,
        ),
      confirm: async (userId, clinicId, appointmentId, revision) => {
        await db.query(
          `insert into appointment_attendance (user_id, clinic_id, appointment_id, revision)
           values ($1,$2,$3,$4)
           on conflict (user_id, clinic_id, appointment_id) do update set revision = excluded.revision
           where appointment_attendance.revision <> excluded.revision`,
          [userId, clinicId, appointmentId, revision],
        );
      },
    },
    waitlist: {
      create: async (s) => {
        await db.query(
          `insert into waitlist_subscriptions (id, user_id, clinic_id, branch_id, doctor_id,
             service_ids, date_from, date_to, appointment_id, appointment_start, status, created_at,
             preferences)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            s.id,
            s.userId,
            s.clinicId,
            s.branchId,
            s.doctorId,
            s.serviceIds,
            s.dateFrom,
            s.dateTo,
            s.appointmentId,
            s.appointmentStart,
            s.status,
            s.createdAt,
            s.preferences ?? null,
          ],
        );
      },
      get: (id) => one("select * from waitlist_subscriptions where id = $1", [id], subFrom),
      update: (id, patch) =>
        patchRow(db, "waitlist_subscriptions", SUB_COLUMNS, { column: "id", value: id }, patch),
      listByUser: (userId) =>
        many(
          "select * from waitlist_subscriptions where user_id = $1 order by created_at desc",
          [userId],
          subFrom,
        ),
      listActive: (clinicId) =>
        many(
          `select * from waitlist_subscriptions where clinic_id = $1 and status = 'active'
           order by created_at`,
          [clinicId],
          subFrom,
        ),
      addOffer: async (o) => {
        await db.query(
          `insert into waitlist_offers (id, subscription_id, clinic_id, day, time, sent_at, outcome, released_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            o.id,
            o.subscriptionId,
            o.clinicId,
            o.day,
            o.time,
            o.sentAt,
            o.outcome,
            o.releasedAt ?? null,
          ],
        );
      },
      getOffer: (id) => one("select * from waitlist_offers where id = $1", [id], offerFrom),
      updateOffer: async (id, patch) => {
        if (patch.outcome)
          await db.query("update waitlist_offers set outcome = $1 where id = $2", [
            patch.outcome,
            id,
          ]);
      },
      markAccepted: async (id, at) => {
        await db.query(
          "update waitlist_offers set accepted_at = $2 where id = $1 and accepted_at is null",
          [id, at],
        );
      },
      finishOffer: async (id, appointmentId, at) => {
        await db.query(
          `with booked as (
             update waitlist_offers set outcome = 'booked', booked_appointment_id = $2,
               booked_at = coalesce(booked_at, $3)
             where id = $1 returning subscription_id
           ) update waitlist_subscriptions set status = 'fulfilled'
             where id in (select subscription_id from booked)`,
          [id, appointmentId, at],
        );
      },
      latestOffer: (ids, from, to) =>
        one(
          `select * from waitlist_offers where clinic_id = any($1) and sent_at between $2 and $3
         order by (outcome = 'booked') desc, coalesce(booked_at,sent_at) desc, id desc limit 1`,
          [ids, from, to],
          offerFrom,
        ),
      offersOf: (subscriptionId) =>
        many(
          "select * from waitlist_offers where subscription_id = $1 order by sent_at desc",
          [subscriptionId],
          offerFrom,
        ),
      stats: async (clinicIds, from, to) => {
        const r = (
          await db.query<{
            subscriptions: string;
            offers: string;
            accepted: string;
            booked: string;
            expired: string;
            median: number | null;
          }>(
            `select (select count(*) from waitlist_subscriptions
                      where clinic_id = any($1) and created_at >= $2 and created_at <= $3) as subscriptions,
                    count(*) as offers,
                    count(*) filter (where accepted_at is not null or outcome = 'booked') as accepted,
                    count(*) filter (where outcome = 'booked') as booked,
                    count(*) filter (where outcome = 'sent' and least(
                      sent_at + $4::int * interval '1 millisecond',
                      (day::date + time::time) at time zone 'UTC'
                        - $5::int * interval '1 minute' - $6::int * interval '1 millisecond'
                    ) <= $3) as expired,
                    percentile_cont(0.5) within group (
                      order by greatest(0, extract(epoch from (booked_at - sent_at)))
                    ) filter (where outcome = 'booked' and booked_at is not null) as median
             from waitlist_offers where clinic_id = any($1) and sent_at >= $2 and sent_at <= $3`,
            [
              clinicIds,
              from,
              to,
              WAITLIST_OFFER_TTL_MS,
              MYDOC_UTC_OFFSET_MINUTES,
              WAITLIST_OFFER_LEAD_MS,
            ],
          )
        ).rows[0]!;
        return {
          subscriptions: Number(r.subscriptions),
          offersSent: Number(r.offers),
          offersAccepted: Number(r.accepted),
          slotsFilled: Number(r.booked),
          offersExpired: Number(r.expired),
          medianTimeToBookSeconds: r.median,
        };
      },
    },

    devices: {
      upsert: async (d) =>
        (await one(
          `insert into devices (id, user_id, session_id, expo_push_token, platform, created_at,
             last_seen_at) values ($1,$2,$3,$4,$5,$6,$7)
           on conflict (expo_push_token) do update set user_id = excluded.user_id,
             session_id = excluded.session_id, platform = excluded.platform,
             last_seen_at = excluded.last_seen_at
           returning *`,
          [d.id, d.userId, d.sessionId, d.expoPushToken, d.platform, d.createdAt, d.lastSeenAt],
          deviceFrom,
        ))!,
      get: (id) => one("select * from devices where id = $1", [id], deviceFrom),
      listByUser: (userId) =>
        many("select * from devices where user_id = $1 order by created_at", [userId], deviceFrom),
      countBySession: async (sessionId) =>
        Number(
          (
            await db.query<{ n: string }>(
              "select count(*) as n from devices where session_id = $1",
              [sessionId],
            )
          ).rows[0]!.n,
        ),
      remove: async (id) => {
        await db.query("delete from devices where id = $1", [id]);
      },
      removeBySession: async (sessionId) => {
        await db.query("delete from devices where session_id = $1", [sessionId]);
      },
    },

    pushPreferences: {
      get: async (userId, role) =>
        (await one(
          "select prefs from push_preferences where user_id = $1 and role = $2",
          [userId, role],
          (r) => r.prefs,
        )) ?? {},
      set: async (userId, role, values) => {
        await db.query(
          `insert into push_preferences (user_id, role, prefs) values ($1, $2, $3)
           on conflict (user_id, role) do update set prefs = push_preferences.prefs || excluded.prefs`,
          [userId, role, JSON.stringify(values)],
        );
      },
    },

    syncCursors: {
      get: async (clinicId) => {
        const v = await one(
          "select last_log_id from sync_cursors where clinic_id = $1",
          [clinicId],
          (r) => Number(r.last_log_id),
        );
        return v;
      },
      set: async (clinicId, lastLogId) => {
        await db.query(
          `insert into sync_cursors (clinic_id, last_log_id) values ($1, $2)
           on conflict (clinic_id) do update set last_log_id = excluded.last_log_id`,
          [clinicId, lastLogId],
        );
      },
    },

    snapshots: {
      get: (name) =>
        one("select data, saved_at from snapshots where name = $1", [name], (r) => ({
          data: r.data as unknown,
          savedAt: r.saved_at as Date,
        })),
      put: async (name, data) => {
        await db.query(
          `insert into snapshots (name, data, saved_at) values ($1, $2, now())
           on conflict (name) do update set data = excluded.data, saved_at = excluded.saved_at`,
          [name, JSON.stringify(data)],
        );
      },
    },

    resetClinic: async (clinicId) => {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query("delete from inbox where clinic_id = $1", [clinicId]);
        await client.query("delete from waitlist_offers where clinic_id = $1", [clinicId]);
        await client.query("delete from waitlist_subscriptions where clinic_id = $1", [clinicId]);
        await client.query("delete from idempotency where clinic_id = $1", [clinicId]);
        await client.query("delete from sync_cursors where clinic_id = $1", [clinicId]);
        await client.query(
          "delete from memberships where clinic_id = $1 and role = 'patient' and linked_by = 'booking'",
          [clinicId],
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
