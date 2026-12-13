import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { AppError, waitlistOfferDeadline } from "@mydoc/shared";
import { REFRESH_REPLAY_HISTORY_LIMIT } from "./types";
import type {
  ClinicRecord,
  DeviceRecord,
  IdempotencyRecord,
  InboxItem,
  Storage,
  WaitlistOffer,
  PushPreferences,
  WaitlistSubscription,
} from "./types";

/**
 * In-process storage for tests and quick starts. Clinics can be persisted to a JSON file
 * (CLINICS_FILE) so `pnpm clinic:add` works without a database; tokens in it stay encrypted.
 */
export function createMemoryStorage({ clinicsFile }: { clinicsFile?: string } = {}): Storage {
  const clinics = new Map<string, ClinicRecord>();
  const users = new Map<string, Awaited<ReturnType<Storage["users"]["create"]>>>();
  const memberships: Awaited<ReturnType<Storage["memberships"]["listByUser"]>> = [];
  const sessions = new Map<string, Parameters<Storage["sessions"]["create"]>[0]>();
  const usedRefreshHashes = new Map<string, string[]>();
  const demo = new Map<string, Parameters<Storage["demoCredentials"]["upsert"]>[0]>();
  const audit: Parameters<Storage["audit"]["append"]>[0][] = [];
  const idempotency = new Map<string, IdempotencyRecord>();
  const inbox: InboxItem[] = [];
  const subscriptions = new Map<string, WaitlistSubscription>();
  const offers = new Map<string, WaitlistOffer>();
  const attendance = new Map<string, string>();
  const cursors = new Map<string, number>();
  const devices = new Map<string, DeviceRecord>();
  const pushPreferences = new Map<string, PushPreferences>();
  const snapshots = new Map<string, { data: unknown; savedAt: Date }>();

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
    ready: async () => true,
    clinics: {
      list: async () => [...clinics.values()].sort((a, b) => a.name.localeCompare(b.name, "ru")),
      get: async (id) => clinics.get(id) ?? null,
      upsert: async (record, guard) => {
        const existing = clinics.get(record.id);
        if (guard && existing && existing.encryptedToken !== guard.expectedToken) return false;
        clinics.set(record.id, record);
        persistClinics();
        return true;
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
      findByMyDocId: async (clinicId, role, mydocId) =>
        memberships.filter(
          (m) =>
            m.clinicId === clinicId &&
            m.role === role &&
            (role === "patient" ? m.mydocPatientId : m.mydocUserId) === mydocId,
        ),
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
      listActive: async (userId, at) =>
        [...sessions.values()]
          .filter(
            (session) => session.userId === userId && !session.revokedAt && session.expiresAt > at,
          )
          .sort((a, b) => b.lastUsedAt.getTime() - a.lastUsedAt.getTime()),
      rotate: async (id, rotation) => {
        const s = sessions.get(id);
        if (
          !s ||
          s.revokedAt ||
          s.expiresAt <= rotation.at ||
          s.generation !== rotation.expectedGeneration ||
          s.refreshTokenHash !== rotation.expectedHash ||
          !s.roles.includes(rotation.role)
        )
          return null;
        usedRefreshHashes.set(
          id,
          [s.refreshTokenHash, ...(usedRefreshHashes.get(id) ?? [])].slice(
            0,
            REFRESH_REPLAY_HISTORY_LIMIT,
          ),
        );
        s.refreshTokenHash = rotation.nextHash;
        s.generation++;
        s.activeRole = rotation.role;
        s.lastUsedAt = rotation.at;
        s.expiresAt = rotation.expiresAt;
        return { ...s, roles: [...s.roles] };
      },
      revokeReused: async (id, hash, at) => {
        const s = sessions.get(id);
        if (!s || s.revokedAt || s.expiresAt <= at || !usedRefreshHashes.get(id)?.includes(hash))
          return false;
        s.revokedAt = at;
        return true;
      },
      revoke: async (id, at) => {
        const s = sessions.get(id);
        if (s && !s.revokedAt) s.revokedAt = at;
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
      claim: async (record) => {
        const key = `${record.userId}:${record.key}`;
        if ((idempotency.get(key)?.expiresAt.getTime() ?? 0) > Date.now()) return false;
        if (idempotency.size >= 10_000) {
          for (const [existingKey, existing] of idempotency) {
            if (existing.expiresAt.getTime() <= Date.now()) idempotency.delete(existingKey);
          }
          if (idempotency.size >= 10_000) throw new AppError("RATE_LIMITED");
        }
        idempotency.set(key, record);
        return true;
      },
      resolve: async (record, appointmentId, patientId) => {
        const key = `${record.userId}:${record.key}`;
        const current = idempotency.get(key);
        if (!current || current.attemptId !== record.attemptId || current.appointmentId !== null)
          return false;
        idempotency.set(key, { ...current, appointmentId, patientId });
        return true;
      },
      release: async (record) => {
        const key = `${record.userId}:${record.key}`;
        const current = idempotency.get(key);
        if (current?.attemptId === record.attemptId && current?.appointmentId === null)
          idempotency.delete(key);
      },
    },
    inbox: {
      add: async (item) => {
        inbox.push(item);
        if (inbox.length > 20_000) inbox.splice(0, inbox.length - 20_000);
      },
      list: async (userId, role, limit) =>
        inbox
          .filter((i) => i.userId === userId && i.role === role)
          .slice(-limit)
          .reverse(),
      markRead: async (userId, role, ids, at) => {
        for (const item of inbox) {
          if (item.userId !== userId || item.role !== role || item.readAt) continue;
          if (ids === "all" || ids.includes(item.id)) item.readAt = at;
        }
      },
    },
    attendance: {
      get: async (userId, clinicId, appointmentId) =>
        attendance.get(`${userId}:${clinicId}:${appointmentId}`) ?? null,
      confirm: async (userId, clinicId, appointmentId, revision) => {
        attendance.set(`${userId}:${clinicId}:${appointmentId}`, revision);
      },
    },
    waitlist: {
      create: async (sub) => {
        subscriptions.set(sub.id, sub);
      },
      get: async (id) => subscriptions.get(id) ?? null,
      update: async (id, patch) => {
        const sub = subscriptions.get(id);
        if (sub) Object.assign(sub, patch);
      },
      listByUser: async (userId) =>
        [...subscriptions.values()]
          .filter((s) => s.userId === userId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      listActive: async (clinicId) =>
        [...subscriptions.values()]
          .filter((s) => s.clinicId === clinicId && s.status === "active")
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
      addOffer: async (offer) => {
        offers.set(offer.id, offer);
      },
      getOffer: async (id) => offers.get(id) ?? null,
      updateOffer: async (id, patch) => {
        const offer = offers.get(id);
        if (offer) Object.assign(offer, patch);
      },
      markAccepted: async (id, at) => {
        const offer = offers.get(id);
        if (offer) offer.acceptedAt ??= at;
      },
      finishOffer: async (id, appointmentId, at) => {
        const offer = offers.get(id);
        if (!offer) return;
        offer.outcome = "booked";
        offer.bookedAppointmentId = appointmentId;
        offer.bookedAt ??= at;
        const sub = subscriptions.get(offer.subscriptionId);
        if (sub) sub.status = "fulfilled";
      },
      latestOffer: async (ids, from, to) =>
        [...offers.values()]
          .filter((o) => ids.includes(o.clinicId) && o.sentAt >= from && o.sentAt <= to)
          .sort(
            (a, b) =>
              Number(b.outcome === "booked") - Number(a.outcome === "booked") ||
              (b.bookedAt ?? b.sentAt).getTime() - (a.bookedAt ?? a.sentAt).getTime() ||
              b.id.localeCompare(a.id),
          )[0] ?? null,
      offersOf: async (subscriptionId) =>
        [...offers.values()]
          .filter((o) => o.subscriptionId === subscriptionId)
          .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime()),
      stats: async (clinicIds, from, to) => {
        const inScope = (clinicId: string, at: Date) =>
          clinicIds.includes(clinicId) && at >= from && at <= to;
        const sent = [...offers.values()].filter((o) => inScope(o.clinicId, o.sentAt));
        const times = sent
          .flatMap((o) =>
            o.outcome === "booked" && o.bookedAt
              ? [Math.max(0, o.bookedAt.getTime() - o.sentAt.getTime()) / 1000]
              : [],
          )
          .sort((a, b) => a - b);
        const mid = Math.floor(times.length / 2);
        return {
          subscriptions: [...subscriptions.values()].filter((s) => inScope(s.clinicId, s.createdAt))
            .length,
          offersSent: sent.length,
          offersAccepted: sent.filter((o) => o.acceptedAt || o.outcome === "booked").length,
          slotsFilled: sent.filter((o) => o.outcome === "booked").length,
          offersExpired: sent.filter((o) => o.outcome === "sent" && waitlistOfferDeadline(o) <= to)
            .length,
          medianTimeToBookSeconds: times.length
            ? (times[mid]! + times[Math.floor((times.length - 1) / 2)]!) / 2
            : null,
        };
      },
    },
    devices: {
      upsert: async (record) => {
        const known = [...devices.values()].find((d) => d.expoPushToken === record.expoPushToken);
        const stored = known
          ? Object.assign(known, {
              userId: record.userId,
              sessionId: record.sessionId,
              platform: record.platform,
              lastSeenAt: record.lastSeenAt,
            })
          : { ...record };
        devices.set(stored.id, stored);
        return { ...stored };
      },
      get: async (id) => {
        const d = devices.get(id);
        return d ? { ...d } : null;
      },
      listByUser: async (userId) =>
        [...devices.values()].filter((d) => d.userId === userId).map((d) => ({ ...d })),
      countBySession: async (sessionId) =>
        [...devices.values()].filter((d) => d.sessionId === sessionId).length,
      remove: async (id) => {
        devices.delete(id);
      },
      removeBySession: async (sessionId) => {
        for (const [id, d] of devices) if (d.sessionId === sessionId) devices.delete(id);
      },
    },
    pushPreferences: {
      get: async (userId, role) => ({ ...pushPreferences.get(`${userId}:${role}`) }),
      set: async (userId, role, values) => {
        const key = `${userId}:${role}`;
        pushPreferences.set(key, { ...pushPreferences.get(key), ...values });
      },
    },
    syncCursors: {
      get: async (clinicId) => cursors.get(clinicId) ?? null,
      set: async (clinicId, lastLogId) => {
        cursors.set(clinicId, lastLogId);
      },
    },
    snapshots: {
      get: async (name) => snapshots.get(name) ?? null,
      put: async (name, data) => {
        snapshots.set(name, { data: JSON.parse(JSON.stringify(data)), savedAt: new Date() });
      },
    },
    resetClinic: async (clinicId) => {
      for (let i = inbox.length - 1; i >= 0; i -= 1) {
        if (inbox[i]!.clinicId === clinicId) inbox.splice(i, 1);
      }
      for (const [id, o] of offers) if (o.clinicId === clinicId) offers.delete(id);
      for (const [id, s] of subscriptions) if (s.clinicId === clinicId) subscriptions.delete(id);
      for (const [key, r] of idempotency) if (r.clinicId === clinicId) idempotency.delete(key);
      cursors.delete(clinicId);
      for (let i = memberships.length - 1; i >= 0; i -= 1) {
        const m = memberships[i]!;
        if (m.clinicId === clinicId && m.role === "patient" && m.linkedBy === "booking") {
          memberships.splice(i, 1);
        }
      }
    },
  };
}
