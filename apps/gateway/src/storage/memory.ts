import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import type { ClinicRecord, IdempotencyRecord, Storage } from "./types";

/**
 * In-process storage for tests and quick starts. Clinics can be persisted to a JSON file
 * (CLINICS_FILE) so `pnpm clinic:add` works without a database; tokens in it stay encrypted.
 */
export function createMemoryStorage({ clinicsFile }: { clinicsFile?: string } = {}): Storage {
  const clinics = new Map<string, ClinicRecord>();
  const users = new Map<string, Awaited<ReturnType<Storage["users"]["create"]>>>();
  const memberships: Awaited<ReturnType<Storage["memberships"]["listByUser"]>> = [];
  const sessions = new Map<string, Parameters<Storage["sessions"]["create"]>[0]>();
  const demo = new Map<string, Parameters<Storage["demoCredentials"]["upsert"]>[0]>();
  const audit: Parameters<Storage["audit"]["append"]>[0][] = [];
  const idempotency = new Map<string, IdempotencyRecord>();

  if (clinicsFile && existsSync(clinicsFile)) {
    const saved = JSON.parse(readFileSync(clinicsFile, "utf8")) as (Omit<
      ClinicRecord,
      "createdAt"
    > & {
      createdAt: string;
    })[];
    for (const c of saved) clinics.set(c.id, { ...c, createdAt: new Date(c.createdAt) });
  }
  const persistClinics = () => {
    if (!clinicsFile) return;
    writeFileSync(
      clinicsFile,
      `${JSON.stringify(
        [...clinics.values()].filter((c) => c.source === "mydoc"),
        null,
        2,
      )}\n`,
    );
  };

  return {
    kind: "memory",
    clinics: {
      list: async () => [...clinics.values()].sort((a, b) => a.name.localeCompare(b.name, "ru")),
      get: async (id) => clinics.get(id) ?? null,
      upsert: async (record) => {
        clinics.set(record.id, record);
        persistClinics();
      },
    },
    users: {
      findByPhone: async (phone) => [...users.values()].find((u) => u.phone === phone) ?? null,
      findById: async (id) => users.get(id) ?? null,
      create: async ({ phone, displayName }) => {
        const user = {
          id: randomUUID(),
          phone,
          displayName,
          consentVersion: null,
          consentAcceptedAt: null,
          createdAt: new Date(),
        };
        users.set(user.id, user);
        return user;
      },
      update: async (id, patch) => {
        const user = users.get(id);
        if (!user) throw new Error(`User ${id} not found`);
        Object.assign(user, patch);
        return user;
      },
    },
    memberships: {
      listByUser: async (userId, role) =>
        memberships.filter((m) => m.userId === userId && (role === undefined || m.role === role)),
      replaceForRole: async (userId, role, next) => {
        for (let i = memberships.length - 1; i >= 0; i -= 1) {
          const m = memberships[i]!;
          if (m.userId === userId && m.role === role) memberships.splice(i, 1);
        }
        memberships.push(...next);
      },
    },
    sessions: {
      create: async (record) => {
        sessions.set(record.id, { ...record });
      },
      get: async (id) => {
        const s = sessions.get(id);
        return s ? { ...s, roles: [...s.roles] } : null;
      },
      update: async (id, patch) => {
        const s = sessions.get(id);
        if (s) Object.assign(s, patch);
      },
    },
    demoCredentials: {
      findByPhone: async (phone) => demo.get(phone) ?? null,
      upsert: async (credential) => {
        demo.set(credential.phone, credential);
      },
    },
    audit: {
      append: async (entry) => {
        audit.push(entry);
        if (audit.length > 5000) audit.splice(0, audit.length - 5000);
      },
      recent: async (limit) => audit.slice(-limit).reverse(),
    },
    idempotency: {
      get: async (userId, key) => {
        const record = idempotency.get(`${userId}:${key}`);
        if (!record) return null;
        if (record.expiresAt.getTime() <= Date.now()) {
          idempotency.delete(`${userId}:${key}`);
          return null;
        }
        return record;
      },
      put: async (record) => {
        idempotency.set(`${record.userId}:${record.key}`, record);
        if (idempotency.size > 10_000) {
          const oldest = idempotency.keys().next().value;
          if (oldest !== undefined) idempotency.delete(oldest);
        }
      },
    },
  };
}
