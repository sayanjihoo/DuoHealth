import { mkdtemp, rm, rmdir, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildGateway } from "../app";
import { createMemoryStorage } from "../storage/memory";
import { createHarness, PHONES, TEST_TOKENS, testConfig } from "./harness";

const protectedProfile = {
  NODE_ENV: "production",
  DEPLOYMENT_PROFILE: "staging",
  AUTH_PROVIDER: "mydoc",
  DEMO_SEED_CLINICS: "false",
  STORAGE: "postgres",
  DATABASE_URL: "postgresql://synthetic@db.example.test/test?sslmode=verify-full",
  DATABASE_MIGRATE: "false",
  JWT_SECRET: Buffer.alloc(48, 12).toString("base64"),
  MYDOC_MIN_TIME_MS: "2000",
};

describe("deployment profiles", () => {
  it("requires explicit live safeguards and certificate validation", () => {
    expect(testConfig(protectedProfile).profile).toBe("staging");
    expect(() => testConfig({ ...protectedProfile, AUTH_PROVIDER: "demo" })).toThrow();
    expect(() => testConfig({ ...protectedProfile, DATABASE_MIGRATE: "true" })).toThrow();
    expect(() =>
      testConfig({
        ...protectedProfile,
        DATABASE_URL: "postgresql://synthetic@db.example.test/test",
      }),
    ).toThrow();
    expect(() => testConfig({ ...protectedProfile, MYDOC_ALLOW_FIRST_BOOKING: "true" })).toThrow();
    expect(() => testConfig({ ...protectedProfile, CORS_ORIGINS: "http://site.test" })).toThrow();
    expect(() =>
      testConfig({
        ...protectedProfile,
        DATABASE_URL: `${protectedProfile.DATABASE_URL}&sslmode=disable`,
      }),
    ).toThrow();
  });

  it("reports staging healthy but not ready while the identity provider is unavailable", async () => {
    const { app } = await buildGateway({
      config: testConfig(protectedProfile),
      storage: createMemoryStorage(),
      logger: false,
    });
    try {
      expect((await app.inject("/health")).statusCode).toBe(200);
      expect((await app.inject("/ready")).statusCode).toBe(503);
    } finally {
      await app.close();
    }
  });

  it("keeps lab/demo settings out of a live sandbox", () => {
    const config = {
      DEPLOYMENT_PROFILE: "test-sandbox",
      AUTH_PROVIDER: "mydoc",
      DEMO_SEED_CLINICS: "false",
      MYDOC_MIN_TIME_MS: "2000",
    };
    expect(testConfig(config).profile).toBe("test-sandbox");
    expect(() => testConfig({ ...config, ASSISTANT_LAB_CHAT_ENABLED: "1" })).toThrow();
    expect(() => testConfig({ ...config, SYNC_INTERVAL_MS: "1000" })).toThrow();
    expect(() => testConfig({ ...config, STORAGE: "postgres" })).toThrow();
    expect(() => testConfig({ ...config, MYDOC_PAUSE_FILE: "relative.pause" })).toThrow();
    expect(() => testConfig({ MYDOC_PAUSE_FILE: "/tmp/pause" })).toThrow();
  });
});

it("pauses MyDoc requests and an existing client immediately while allowing logout", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mydoc-pause-"));
  const marker = join(dir, "mydoc.pause");
  let sent = 0;
  try {
    const { app, deps } = await buildGateway({
      config: testConfig({
        ...protectedProfile,
        MYDOC_PAUSE_FILE: marker,
        MYDOC_CLINIC_MD_TOKEN: TEST_TOKENS.alpha,
        MYDOC_CLINIC_MD_NAME: "Synthetic MD",
        MYDOC_CLINIC_MD_URL: "https://live.test/api",
      }),
      storage: createMemoryStorage(),
      logger: false,
      mydocFetch: async () => {
        sent++;
        return Response.json({
          IsSuccess: true,
          Data: [{ id: 1, name: "Synthetic branch", short_name: "MD" }],
          Pagination: null,
        });
      },
    });
    try {
      const user = await deps.storage.users.create({
        phone: "77000009999",
        displayName: "Synthetic",
      });
      const { tokens } = await deps.sessions.create(user, ["patient"], "patient", null);
      const headers = { authorization: `Bearer ${tokens.accessToken}` };
      const client = await deps.registry.client("md");
      await writeFile(marker, "", { mode: 0o600 });
      expect((await app.inject("/health")).headers["x-duohealth-mydoc-paused"]).toBe("true");
      expect((await app.inject("/ready")).statusCode).toBe(503);
      for (const url of ["/v1/public/clinics", "/v1/patient/appointments"]) {
        const response = await app.inject({ url, headers });
        expect(response.statusCode).toBe(503);
        expect(response.headers["cache-control"]).toBe("no-store");
        expect(response.json()).toMatchObject({ error: { code: "MYDOC_UNAVAILABLE" } });
      }
      expect(await deps.sync.tick()).toBe(0);
      await expect(client.request("GET", "/branches", { retries: 0 })).rejects.toMatchObject({
        kind: "network",
      });
      expect(sent).toBe(0);
      expect(
        (await app.inject({ method: "POST", url: "/v1/auth/logout", headers })).statusCode,
      ).toBe(204);
      await unlink(marker);
      expect((await app.inject({ url: "/v1/patient/appointments", headers })).statusCode).toBe(401);
      const catalog = await app.inject("/v1/public/clinics");
      expect(catalog.json().clinics).toMatchObject([{ id: "md", source: "mydoc" }]);
      expect(sent).toBe(1);
      await rmdir(dir);
      expect((await app.inject("/v1/public/clinics")).statusCode).toBe(503);
      expect(sent).toBe(1);
    } finally {
      await app.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("exposes the guest catalog while keeping patient, document and doctor routes private", async () => {
  const env = await createHarness();
  try {
    expect((await env.app.inject("/v1/public/clinics")).json().clinics).toHaveLength(2);
    for (const path of [
      "/v1/patient/appointments",
      "/v1/patient/clinics/alpha/visits",
      "/v1/patient/clinics/alpha/files",
      "/v1/doctor/clinics/alpha/schedule",
    ]) {
      const response = await env.app.inject(path);
      expect(response.statusCode).toBe(401);
      expect(response.headers["cache-control"]).toBe("no-store");
    }
    const services = await env.app.inject("/v1/public/clinics/alpha/services?branchId=101");
    expect(services.json().services.length).toBeGreaterThan(0);
    const doctors = await env.app.inject(
      "/v1/public/clinics/alpha/doctors?branchId=101&serviceIds=1203",
    );
    expect(doctors.json().doctors.length).toBeGreaterThan(0);
    const windows = await env.app.inject(
      "/v1/public/clinics/alpha/availability?branchId=101&doctorId=1103&serviceIds=1203",
    );
    expect(windows.json().availableDates.length).toBeGreaterThan(0);
  } finally {
    await env.close();
  }
});

it("reports availability only for the requested day when the catalog returns another date", async () => {
  const env = await createHarness({
    now: () => Date.parse("2026-12-13T06:00:00Z"),
    wrapFetch: (fetch) => async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/bookingavailability")) {
        return Response.json({
          IsSuccess: true,
          Pagination: null,
          Data: {
            date: "2026-12-15",
            available_dates: ["2026-12-12", "2026-12-15"],
            min_duration: 900,
            slots: [{ from: 32400, to: 36000 }],
          },
        });
      }
      return fetch(input, init);
    },
  });
  try {
    const response = await env.app.inject(
      "/v1/public/clinics/alpha/availability?branchId=101&doctorId=1103&serviceIds=1203&date=2026-12-14",
    );
    expect(response.json()).toMatchObject({
      date: "2026-12-14",
      times: [],
      availableDates: ["2026-12-15"],
    });
  } finally {
    await env.close();
  }
});

it("preserves the ordinary live catalog without accepting a public clinical write", async () => {
  const env = await createHarness({
    config: {
      DEPLOYMENT_PROFILE: "test-sandbox",
      AUTH_PROVIDER: "mydoc",
      DEMO_SEED_CLINICS: "false",
      MYDOC_MIN_TIME_MS: "2000",
      MYDOC_CLINIC_MD_TOKEN: TEST_TOKENS.alpha,
      MYDOC_CLINIC_MD_NAME: "Synthetic MD",
      MYDOC_CLINIC_MD_URL: "https://live.test/api",
    },
  });
  try {
    const catalog = await env.app.inject("/v1/public/clinics");
    expect(catalog.json().clinics).toMatchObject([{ id: "md", source: "mydoc" }]);
    expect(
      (await env.app.inject({ method: "POST", url: "/v1/public/clinics/md/first-appointment" }))
        .statusCode,
    ).toBe(403);
  } finally {
    await env.close();
  }
});

it("permits one refresh transition and records the replay without returning credentials", async () => {
  const env = await createHarness();
  try {
    const { tokens } = await env.login("patient", PHONES.p1);
    const refresh = () =>
      env.app.inject({
        method: "POST",
        url: "/v1/auth/refresh",
        payload: { refreshToken: tokens.refreshToken },
      });
    const results = await Promise.all([refresh(), refresh()]);
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([200, 401]);
    const success = results.find((res) => res.statusCode === 200)!;
    expect(success.headers["cache-control"]).toBe("no-store");
    expect((await env.get("/v1/me", success.json().tokens.accessToken)).statusCode).toBe(401);
  } finally {
    await env.close();
  }
});

it("lists and revokes only the current user's device sessions", async () => {
  const env = await createHarness();
  try {
    const main = await env.login("patient", PHONES.p1);
    const secondary = await env.login("patient", PHONES.p1);
    const other = await env.login("patient", PHONES.p2);
    const device = (response: typeof main) => response.tokens.refreshToken.split(".")[0]!;
    const list = () => env.get("/v1/me/sessions", main.tokens.accessToken);
    const revoke = (id: string) =>
      env.app.inject({
        method: "DELETE",
        url: `/v1/me/sessions/${id}`,
        headers: { authorization: `Bearer ${main.tokens.accessToken}` },
      });
    expect((await list()).json().sessions).toHaveLength(2);
    expect((await revoke(device(other))).statusCode).toBe(404);
    expect((await revoke(device(secondary))).statusCode).toBe(204);
    expect((await env.get("/v1/me", secondary.tokens.accessToken)).statusCode).toBe(401);
    expect((await env.get("/v1/me", other.tokens.accessToken)).statusCode).toBe(200);
    expect((await list()).json().sessions).toMatchObject([{ current: true }]);
  } finally {
    await env.close();
  }
});
