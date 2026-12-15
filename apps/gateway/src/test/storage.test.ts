import { afterAll, describe, expect, it } from "vitest";
import { buildMockApp } from "@mydoc/mock-mydoc";
import { loadConfig } from "../config";
import { attachDemoMisState } from "../demo/misState";
import { createMemoryStorage } from "../storage/memory";
import {
  bindDeploymentProfile,
  createPostgresStorage,
  type PostgresStorage,
} from "../storage/postgres";
import type { Storage } from "../storage/types";

/**
 * The storage contract, run on memory always and on PostgreSQL when TEST_DATABASE_URL is set
 * (the whole integration suite also runs on PostgreSQL then — see harness.ts).
 */
const url = process.env.TEST_DATABASE_URL;
const opened: { storage: PostgresStorage; schema: string }[] = [];

async function postgres(schema: string): Promise<PostgresStorage> {
  const storage = await createPostgresStorage({ connectionString: url!, schema, max: 2 });
  opened.push({ storage, schema });
  return storage;
}
const schemaName = (tag: string) =>
  `t_${tag}_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;

it.skipIf(!url)(
  "binds a database once and prevents reusing it in another environment",
  async () => {
    const schema = schemaName("profile");
    const storage = await postgres(schema);
    await bindDeploymentProfile(storage.pool, "staging");
    await expect(bindDeploymentProfile(storage.pool, "production")).rejects.toThrow(
      "another deployment profile",
    );
    const checking = await createPostgresStorage({
      connectionString: url!,
      schema,
      max: 1,
      migrateOnStart: false,
      deploymentProfile: "staging",
    });
    try {
      expect(await checking.ready()).toBe(true);
    } finally {
      await checking.close();
    }
  },
);

afterAll(async () => {
  for (const { storage, schema } of opened) {
    await storage.pool.query(`drop schema if exists ${schema} cascade`);
    await storage.close();
  }
});

const kinds: [string, () => Promise<Storage>][] = [
  ["memory", async () => createMemoryStorage()],
  ...(url
    ? [["postgres", () => postgres(schemaName("contract"))] as [string, () => Promise<Storage>]]
    : []),
];

describe.each(kinds)("storage contract — %s", (_kind, make) => {
  it("users: one row per phone, patch keeps the rest", async () => {
    const s = await make();
    const a = await s.users.create({ phone: "77000000099", displayName: "Демо" });
    const b = await s.users.create({ phone: "77000000098", displayName: "Демо 2" });
    expect(a.id).not.toBe(b.id);
    const at = new Date("2026-12-10T10:00:00Z");
    const updated = await s.users.update(a.id, { consentVersion: "v1", consentAcceptedAt: at });
    expect(updated).toMatchObject({
      phone: "77000000099",
      displayName: "Демо",
      consentVersion: "v1",
    });
    expect((await s.users.findByPhone("77000000099"))!.consentAcceptedAt!.getTime()).toBe(
      at.getTime(),
    );
  });

  it("memberships: replace per role, find by MyDoc id", async () => {
    const s = await make();
    const u = await s.users.create({ phone: "77000000097", displayName: "Демо" });
    const base = { userId: u.id, mydocUserId: null, branchIds: [], linkedAt: new Date() };
    await s.memberships.replaceForRole(u.id, "patient", [
      { ...base, role: "patient", clinicId: "alpha", mydocPatientId: 5, linkedBy: "iin" },
      { ...base, role: "patient", clinicId: "beta", mydocPatientId: 7, linkedBy: "booking" },
    ]);
    await s.memberships.replaceForRole(u.id, "doctor", [
      {
        ...base,
        role: "doctor",
        clinicId: "alpha",
        mydocPatientId: null,
        mydocUserId: 1103,
        branchIds: [101],
      },
    ]);
    expect((await s.memberships.listByUser(u.id)).length).toBe(3);
    expect((await s.memberships.findByMyDocId("beta", "patient", 7))[0]).toMatchObject({
      userId: u.id,
      linkedBy: "booking",
    });
    expect((await s.memberships.findByMyDocId("alpha", "doctor", 1103))[0]!.branchIds).toEqual([
      101,
    ]);
    await s.memberships.replaceForRole(u.id, "patient", []);
    expect((await s.memberships.listByUser(u.id, "patient")).length).toBe(0);
    expect((await s.memberships.listByUser(u.id, "doctor")).length).toBe(1);
  });

  it("devices: a known push token moves to the new session", async () => {
    const s = await make();
    const now = new Date();
    const first = await s.devices.upsert({
      id: "dev-1",
      userId: "u1",
      sessionId: "s1",
      expoPushToken: "ExponentPushToken[demo-1]",
      platform: "ios",
      createdAt: now,
      lastSeenAt: now,
    });
    const moved = await s.devices.upsert({
      id: "dev-2",
      userId: "u2",
      sessionId: "s2",
      expoPushToken: "ExponentPushToken[demo-1]",
      platform: "ios",
      createdAt: now,
      lastSeenAt: now,
    });
    expect(moved.id).toBe(first.id);
    expect(moved).toMatchObject({ userId: "u2", sessionId: "s2" });
    expect(await s.devices.countBySession("s1")).toBe(0);
    await s.devices.removeBySession("s2");
    expect(await s.devices.get(first.id)).toBeNull();
  });

  it("push preferences merge; snapshots round-trip", async () => {
    const s = await make();
    await s.pushPreferences.set("u1", "patient", { "appointment.created": false });
    await s.pushPreferences.set("u1", "patient", { "appointment.cancelled": true });
    expect(await s.pushPreferences.get("u1", "patient")).toEqual({
      "appointment.created": false,
      "appointment.cancelled": true,
    });
    expect(await s.pushPreferences.get("u1", "doctor")).toEqual({});
    await s.snapshots.put("x", { a: [1, 2], b: { c: "д" } });
    expect((await s.snapshots.get("x"))!.data).toEqual({ a: [1, 2], b: { c: "д" } });
    expect(await s.snapshots.get("missing")).toBeNull();
  });

  it("resetClinic forgets visit-related rows of one clinic only", async () => {
    const s = await make();
    const u = await s.users.create({ phone: "77000000096", displayName: "Демо" });
    const now = new Date();
    const later = new Date(Date.now() + 3_600_000);
    const base = {
      userId: u.id,
      mydocUserId: null,
      branchIds: [],
      linkedAt: now,
      role: "patient" as const,
    };
    await s.memberships.replaceForRole(u.id, "patient", [
      { ...base, clinicId: "alpha", mydocPatientId: 1, linkedBy: "iin" },
      { ...base, clinicId: "alpha", mydocPatientId: 2, linkedBy: "booking" },
      { ...base, clinicId: "beta", mydocPatientId: 3, linkedBy: "booking" },
    ]);
    for (const clinicId of ["alpha", "beta"]) {
      await s.inbox.add({
        id: `inbox-${clinicId}`,
        userId: u.id,
        role: "patient",
        clinicId,
        kind: "appointment.created",
        title: "Запись создана",
        body: "—",
        appointmentId: 1,
        offerId: null,
        day: null,
        time: null,
        createdAt: now,
        readAt: null,
      });
      await s.idempotency.put({
        userId: u.id,
        key: `k-${clinicId}`,
        requestHash: "h",
        clinicId,
        appointmentId: 1,
        expiresAt: later,
      });
      await s.syncCursors.set(clinicId, 42);
    }
    await s.resetClinic("alpha");
    expect((await s.inbox.list(u.id, "patient", 10)).map((i) => i.clinicId)).toEqual(["beta"]);
    expect(await s.idempotency.get(u.id, "k-alpha")).toBeNull();
    expect(await s.idempotency.get(u.id, "k-beta")).not.toBeNull();
    expect(await s.syncCursors.get("alpha")).toBeNull();
    expect(await s.syncCursors.get("beta")).toBe(42);
    expect(
      (await s.memberships.listByUser(u.id, "patient")).map((m) => m.mydocPatientId).sort(),
    ).toEqual([1, 3]);
  });
});

describe("demo MIS state (demo deployment)", () => {
  const tokens = { alpha: "state-alpha", beta: "state-beta" };
  const log = () => undefined;

  it("survives a restart: what was written comes back", async () => {
    const storage = createMemoryStorage();
    const first = buildMockApp({ tokens, publicBaseUrl: "http://demo.test" });
    const state = await attachDemoMisState({
      storage,
      mock: first,
      clinicIds: ["alpha", "beta"],
      maxAgeDays: 7,
      persistent: true,
      log,
      debounceMs: 1,
    });
    expect(state.outcome).toBe("fresh");
    const alpha = first.store.subscribers.find((s) => s.key === "alpha")!;
    const row = {
      ...alpha.journal[0]!,
      id: alpha.nextId.journal++,
      comment: "демо: после рестарта",
    };
    alpha.journal.push(row);
    alpha.blacklist.add(424242);
    state.changed();
    await state.flush();

    const second = buildMockApp({
      tokens: { alpha: "new-alpha", beta: "new-beta" },
      publicBaseUrl: "http://demo.test",
    });
    const again = await attachDemoMisState({
      storage,
      mock: second,
      clinicIds: ["alpha", "beta"],
      maxAgeDays: 7,
      persistent: true,
      log,
    });
    expect(again.outcome).toBe("restored");
    const restored = second.store.subscribers.find((s) => s.key === "alpha")!;
    expect(restored.journal.find((r) => r.id === row.id)?.comment).toBe("демо: после рестарта");
    expect(restored.blacklist.has(424242)).toBe(true);
    expect(restored.nextId.journal).toBe(alpha.nextId.journal);
    // Tokens come from the current configuration, not from the snapshot.
    expect(restored.token).toBe("new-alpha");
    expect(restored.documents instanceof Map).toBe(true);
  });

  it("an old snapshot gives a fresh seed and clears the gateway's links to it", async () => {
    const storage = createMemoryStorage();
    await storage.snapshots.put("demo-mis", { format: 1, seedDay: "2026-01-01", subscribers: [] });
    await storage.syncCursors.set("alpha", 999_999);
    const mock = buildMockApp({ tokens, publicBaseUrl: "http://demo.test" });
    const state = await attachDemoMisState({
      storage,
      mock,
      clinicIds: ["alpha"],
      maxAgeDays: 7,
      persistent: true,
      log,
    });
    expect(state.outcome).toBe("fresh");
    expect(await storage.syncCursors.get("alpha")).toBeNull();
    const saved = (await storage.snapshots.get("demo-mis"))!.data as { seedDay: string };
    expect(saved.seedDay).not.toBe("2026-01-01");
  });

  it("without a persistent storage nothing is kept", async () => {
    const storage = createMemoryStorage();
    const mock = buildMockApp({ tokens, publicBaseUrl: "http://demo.test" });
    const state = await attachDemoMisState({
      storage,
      mock,
      clinicIds: ["alpha"],
      maxAgeDays: 7,
      persistent: false,
      log,
    });
    expect(state.outcome).toBe("off");
    expect(await storage.snapshots.get("demo-mis")).toBeNull();
  });
});

describe.skipIf(!url)("gateway restart on PostgreSQL", () => {
  it("keeps the session, consent and inbox after a restart", async () => {
    const { buildGateway } = await import("../app");
    const { createInjectFetch } = await import("@mydoc/mock-mydoc/testing");
    const { testConfig, TEST_TOKENS, PHONES } = await import("./harness");
    const { CONSENT_VERSION } = await import("@mydoc/shared");
    const schema = schemaName("restart");
    const mock = buildMockApp({ tokens: TEST_TOKENS, publicBaseUrl: "http://mock.test" });
    await mock.ready();
    const start = async () =>
      buildGateway({
        config: testConfig(),
        storage: await postgres(schema),
        mydocFetch: createInjectFetch(mock),
        logger: false,
      });

    const one = await start();
    const login = await one.app.inject({
      method: "POST",
      url: "/v1/auth/patient/login",
      payload: { phone: PHONES.p1, password: "demo1234" },
    });
    expect(login.statusCode).toBe(200);
    const { tokens } = login.json() as { tokens: { accessToken: string; refreshToken: string } };
    const consent = await one.app.inject({
      method: "POST",
      url: "/v1/me/consent",
      headers: { authorization: `Bearer ${tokens.accessToken}` },
      payload: { version: CONSENT_VERSION },
    });
    expect(consent.statusCode).toBe(200);
    await one.app.close();

    const two = await start();
    const me = await two.app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${tokens.accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect((me.json() as { consentAcceptedAt: string | null }).consentAcceptedAt).not.toBeNull();
    const refreshed = await two.app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: tokens.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    await two.app.close();
    await mock.close();
  });
});

describe.skipIf(!url)("live clinic accounts across a gateway restart on PostgreSQL", () => {
  it("keeps valid sessions, refuses revoked, reused and foreign ones", async () => {
    const { buildGateway } = await import("../app");
    const { createInjectFetch } = await import("@mydoc/mock-mydoc/testing");
    const { testConfig, TEST_TOKENS } = await import("./harness");
    const schema = schemaName("live_restart");
    const mock = buildMockApp({ tokens: TEST_TOKENS, publicBaseUrl: "http://mock.test" });
    await mock.ready();
    // Synthetic live clinic "md" served by the mock (card 1501 has phone +7 700 000 00 01).
    const LIVE = {
      AUTH_PROVIDER: "mydoc",
      DEMO_SEED_CLINICS: "false",
      MYDOC_CLINIC_MD_TOKEN: TEST_TOKENS.alpha,
      MYDOC_CLINIC_MD_NAME: "MD",
      MYDOC_CLINIC_MD_URL: "https://live.test/api",
      MYDOC_CLINIC_MD_SOURCE_ID: "1",
      MYDOC_ACCOUNT_PATIENT_ROLE: "patient",
      MYDOC_ACCOUNT_PATIENT_CLINIC: "md",
      MYDOC_ACCOUNT_PATIENT_PHONE: "+7 700 000 00 01",
      MYDOC_ACCOUNT_PATIENT_PASSWORD: "clinic-issued-1",
      MYDOC_ACCOUNT_DOCTOR_ROLE: "doctor",
      MYDOC_ACCOUNT_DOCTOR_CLINIC: "md",
      MYDOC_ACCOUNT_DOCTOR_PHONE: "+7 999 000 00 61",
      MYDOC_ACCOUNT_DOCTOR_PASSWORD: "clinic-issued-2",
      MYDOC_ACCOUNT_DOCTOR_USER_ID: "1103",
    };
    const start = async () =>
      buildGateway({
        config: testConfig(LIVE),
        storage: await postgres(schema),
        mydocFetch: createInjectFetch(mock),
        logger: false,
      });
    type Tokens = { accessToken: string; refreshToken: string };
    const login = async (
      app: Awaited<ReturnType<typeof start>>["app"],
      kind: string,
      phone: string,
      password: string,
    ) => {
      const res = await app.inject({
        method: "POST",
        url: `/v1/auth/${kind}/login`,
        payload: { phone, password },
      });
      expect(res.statusCode).toBe(200);
      return (res.json() as { tokens: Tokens }).tokens;
    };
    const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

    const one = await start();
    const patient = await login(one.app, "patient", "77000000001", "clinic-issued-1");
    const doctor = await login(one.app, "doctor", "79990000061", "clinic-issued-2");
    const out = await one.app.inject({
      method: "POST",
      url: "/v1/auth/logout",
      headers: bearer(doctor.accessToken),
    });
    expect(out.statusCode).toBe(204);
    await one.app.close();

    const two = await start();
    // 1–3: the patient's session survives the restart and reads their own MIS visits.
    const visits = await two.app.inject({
      method: "GET",
      url: "/v1/patient/appointments?scope=past",
      headers: bearer(patient.accessToken),
    });
    expect(visits.statusCode).toBe(200);
    const refreshed = await two.app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: patient.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    // A rotated refresh token is single-use: replaying it is refused.
    const replay = await two.app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: patient.refreshToken },
    });
    expect(replay.statusCode).toBe(401);
    // 5: the doctor logged out before the restart — neither token comes back.
    for (const res of [
      await two.app.inject({
        method: "POST",
        url: "/v1/auth/refresh",
        payload: { refreshToken: doctor.refreshToken },
      }),
      await two.app.inject({
        method: "GET",
        url: "/v1/doctor/clinics/md/protocol-templates",
        headers: bearer(doctor.accessToken),
      }),
    ])
      expect(res.statusCode).toBe(401);
    // 6: a patient token never opens the doctor's workspace.
    const foreign = await two.app.inject({
      method: "GET",
      url: "/v1/doctor/clinics/md/protocol-templates",
      headers: bearer((refreshed.json() as { tokens: Tokens }).tokens.accessToken),
    });
    expect([401, 403]).toContain(foreign.statusCode);
    // 4: a forged or garbage token is refused.
    const forged = await two.app.inject({ method: "GET", url: "/v1/me", headers: bearer("x.y.z") });
    expect(forged.statusCode).toBe(401);
    await two.app.close();
    await mock.close();
  });
});

describe("storage configuration", () => {
  const base = {
    JWT_SECRET: "x".repeat(40),
    CLINIC_TOKEN_ENC_KEY: "y".repeat(40),
  };

  it("refuses STORAGE=postgres without DATABASE_URL instead of silently using memory", () => {
    expect(() => loadConfig({ ...base, STORAGE: "postgres" })).toThrow(/DATABASE_URL is required/);
    expect(() => loadConfig({ ...base, STORAGE: "postgres", DATABASE_URL: "" })).toThrow(
      /DATABASE_URL is required/,
    );
    expect(loadConfig({ ...base }).storage).toBe("memory");
  });

  it("gives up on an unreachable database after the configured attempts", async () => {
    const started = Date.now();
    await expect(
      createPostgresStorage({
        connectionString: "postgresql://nobody:nothing@127.0.0.1:1/none",
        connectAttempts: 2,
      }),
    ).rejects.toMatchObject({ code: "ECONNREFUSED" });
    // One pause of 0.5 s between the two attempts, then the error goes up.
    expect(Date.now() - started).toBeGreaterThanOrEqual(450);
  });
});
