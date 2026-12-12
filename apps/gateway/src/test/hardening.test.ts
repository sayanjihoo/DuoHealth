import { describe, expect, it } from "vitest";
import { linkPatientCards, LIVE_PATIENT_LINK_TTL_MS } from "../auth/linking";
import { TTL } from "../clinics/directory";
import { safeUrl } from "../patient/records";
import { ADMIN_KEY, createHarness, PHONES, TEST_TOKENS } from "./harness";

describe("patient identity", () => {
  it("expires live access and drops the link on a failed verification until a successful login", async () => {
    let now = Date.now();
    let offline = false;
    const phone = "77000000001";
    const iin = "000000000001";
    const env = await createHarness({
      now: () => now,
      config: {
        AUTH_PROVIDER: "mydoc",
        MYDOC_CLINIC_SANDBOX_TOKEN: TEST_TOKENS.alpha,
        MYDOC_CLINIC_SANDBOX_NAME: "Synthetic live test",
        MYDOC_CLINIC_SANDBOX_URL: "https://live.test/api",
      },
      wrapFetch: (next) => async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/patients") && url.searchParams.has("iin")) {
          if (offline) return new Response(null, { status: 503 });
          return Response.json({
            IsSuccess: true,
            Data: [{ id: 1001, iin, phone }],
            Pagination: { HasMore: false },
          });
        }
        return next(input, init);
      },
    });
    try {
      const { deps } = env;
      const user = await deps.storage.users.create({ phone, displayName: "Synthetic patient" });
      const verify = () =>
        linkPatientCards(deps.storage, deps.registry, user.id, iin, phone, deps.now);
      expect((await verify()).memberships.map((m) => m.clinicId)).toEqual(["sandbox"]);
      const { tokens } = await deps.sessions.create(user, ["patient"], "patient", null);
      const memberships = async (token: string) =>
        (await env.get("/v1/me", token)).json().memberships as { clinicId: string }[];
      expect(await memberships(tokens.accessToken)).toMatchObject([{ clinicId: "sandbox" }]);

      now += LIVE_PATIENT_LINK_TTL_MS;
      const refreshed = await deps.sessions.refresh(tokens.refreshToken);
      expect(await memberships(refreshed.tokens.accessToken)).toEqual([]);
      expect(
        (await env.get("/v1/patient/clinics/sandbox/visits", refreshed.tokens.accessToken))
          .statusCode,
      ).toBe(403);

      expect((await verify()).memberships).toHaveLength(1);
      offline = true;
      expect(await verify()).toMatchObject({ memberships: [], unreachable: ["sandbox"] });
      expect(await deps.storage.memberships.listByUser(user.id, "patient")).toEqual([]);
      offline = false;
      expect((await verify()).memberships).toHaveLength(1);
    } finally {
      await env.close();
    }
  });

  it.each(["duplicate", "mismatched phone", "truncated"] as const)(
    "withholds access in the clinic with a %s identity lookup",
    async (kind) => {
      let changed = false;
      const env = await createHarness({
        wrapFetch: (next) => async (input, init) => {
          const response = await next(input, init);
          const url = new URL(String(input));
          const headers = new Headers(init?.headers);
          if (
            !url.pathname.endsWith("/patients") ||
            !url.searchParams.has("iin") ||
            headers.get("authorization") !== TEST_TOKENS.alpha
          )
            return response;
          const data = (await response.json()) as {
            Data?: { id: number; phone: string }[];
            Pagination?: { HasMore: boolean; NextCursor: string };
          };
          if (!data.Data?.length) return Response.json(data);
          changed = true;
          if (kind === "duplicate") data.Data.push({ ...data.Data[0]!, id: 99999 });
          if (kind === "mismatched phone") data.Data[0]!.phone = "77000000098";
          if (kind === "truncated") data.Pagination = { HasMore: true, NextCursor: "next" };
          return Response.json(data);
        },
      });
      try {
        const login = await env.login("patient", PHONES.p1);
        expect(changed).toBe(true);
        expect(login.me.memberships.map((m) => m.clinicId)).toEqual(["beta"]);
        expect(
          (await env.get("/v1/patient/clinics/alpha/visits", login.tokens.accessToken)).statusCode,
        ).toBe(403);
      } finally {
        await env.close();
      }
    },
  );

  it("rejects real login and demo credentials when the MyDoc contract is unavailable", async () => {
    const env = await createHarness({ config: { AUTH_PROVIDER: "mydoc" } });
    try {
      const login = await env.app.inject({
        method: "POST",
        url: "/v1/auth/patient/login",
        payload: { phone: PHONES.p1, password: "demo1234" },
      });
      expect(login.statusCode).toBe(501);
      expect(login.json()).not.toHaveProperty("tokens");
    } finally {
      await env.close();
    }
  });
});

it("uses only recent public service names in summaries and coalesces the refresh", async () => {
  let now = Date.now();
  let reads = 0;
  let release = () => {};
  const blockedRefresh = new Promise<void>((resolve) => {
    release = resolve;
  });
  const env = await createHarness({
    now: () => now,
    wrapFetch: (next) => async (input, init) => {
      if (new URL(String(input)).pathname.endsWith("/services")) {
        reads++;
        if (reads > 1) await blockedRefresh;
      }
      return next(input, init);
    },
  });
  try {
    const directory = env.deps.directory;
    const original = await directory.serviceMap("alpha");
    now += TTL.services + 1;
    const summaries = await Promise.all([
      directory.summaryServiceMap("alpha"),
      directory.summaryServiceMap("alpha"),
    ]);
    const fresh = directory.serviceMap("alpha");
    expect(summaries).toEqual([original, original]);
    release();
    expect(await fresh).toEqual(original);
    expect(reads).toBe(2);
  } finally {
    release();
    await env.close();
  }
});

describe("external addresses and first writes", () => {
  it("uses HTTPS and an explicit origin for live files", () => {
    const origins = ["https://files.example.test"];
    expect(safeUrl("https://files.example.test/report", origins)).toBe(
      "https://files.example.test/report",
    );
    expect(safeUrl("http://files.example.test/report", origins)).toBeNull();
    expect(safeUrl("https://other.example.test/report", origins)).toBeNull();
    expect(safeUrl("https://ignored@files.example.test/report", origins)).toBeNull();
    expect(safeUrl("http://127.0.0.1:8080/synthetic")).toBe("http://127.0.0.1:8080/synthetic");
  });

  it("validates the MyDoc origin before making an onboarding request", async () => {
    let requests = 0;
    const env = await createHarness({
      wrapFetch: (next) => async (input, init) => {
        requests++;
        return next(input, init);
      },
    });
    try {
      const result = await env.app.inject({
        method: "POST",
        url: "/v1/admin/clinics",
        headers: { "x-admin-key": ADMIN_KEY },
        payload: {
          id: "sandbox-clinic",
          name: "Synthetic clinic",
          token: TEST_TOKENS.alpha,
          baseUrl: "https://unapproved.example.test/api",
        },
      });
      expect(result.statusCode).toBe(400);
      expect(requests).toBe(0);
    } finally {
      await env.close();
    }
  });

  it("does not reassign a clinic identifier to a different subscriber", async () => {
    const env = await createHarness();
    try {
      const register = (token: string) =>
        env.app.inject({
          method: "POST",
          url: "/v1/admin/clinics",
          headers: { "x-admin-key": ADMIN_KEY },
          payload: {
            id: "duplicate-check",
            name: "Synthetic subscriber",
            baseUrl: "https://live.test/api",
            patientSourceId: 3,
            token,
          },
        });
      expect((await register(TEST_TOKENS.alpha)).statusCode).toBe(201);
      expect((await register(TEST_TOKENS.beta)).statusCode).toBe(409);
      const branches = await env.deps.registry.branches("duplicate-check");
      expect(branches.some((branch) => branch.id === 101)).toBe(true);
      expect(branches.some((branch) => branch.id === 201)).toBe(false);
    } finally {
      await env.close();
    }
  });

  it("registers only one subscriber when two admins claim the same new clinic", async () => {
    const env = await createHarness();
    try {
      const register = (token: string) =>
        env.app.inject({
          method: "POST",
          url: "/v1/admin/clinics",
          headers: { "x-admin-key": ADMIN_KEY },
          payload: {
            id: "concurrent-clinic",
            name: "Synthetic subscriber",
            baseUrl: "https://live.test/api",
            patientSourceId: 3,
            token,
          },
        });
      const results = await Promise.all([register(TEST_TOKENS.alpha), register(TEST_TOKENS.beta)]);
      expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([201, 409]);
      const winningToken = results[0]?.statusCode === 201 ? TEST_TOKENS.alpha : TEST_TOKENS.beta;
      expect((await register(winningToken)).statusCode).toBe(201);
    } finally {
      await env.close();
    }
  });

  it("shares the upstream cooldown between aliases of the same subscriber", async () => {
    const calls: number[] = [];
    const env = await createHarness({
      config: {
        MYDOC_MIN_TIME_MS: "90",
        MYDOC_CLINIC_ONE_TOKEN: TEST_TOKENS.beta,
        MYDOC_CLINIC_ONE_NAME: "Synthetic subscriber one",
        MYDOC_CLINIC_ONE_URL: "https://live.test/api",
        MYDOC_CLINIC_TWO_TOKEN: TEST_TOKENS.beta,
        MYDOC_CLINIC_TWO_NAME: "Synthetic subscriber two",
        MYDOC_CLINIC_TWO_URL: "https://live.test/api",
      },
      wrapFetch: (next) => async (input, init) => {
        if (new URL(String(input)).hostname === "live.test") calls.push(performance.now());
        return next(input, init);
      },
    });
    try {
      await Promise.all([env.deps.registry.branches("one"), env.deps.registry.branches("two")]);
      expect(calls).toHaveLength(2);
      expect(calls[1]! - calls[0]!).toBeGreaterThanOrEqual(70);
    } finally {
      await env.close();
    }
  });

  it("allows a live catalog but declines an unapproved first booking before upstream", async () => {
    let writes = 0;
    const env = await createHarness({
      config: {
        MYDOC_CLINIC_TEST_BETA_TOKEN: TEST_TOKENS.beta,
        MYDOC_CLINIC_TEST_BETA_NAME: "Synthetic subscriber",
        MYDOC_CLINIC_TEST_BETA_URL: "https://live.test/api",
      },
      wrapFetch: (next) => async (input, init) => {
        if (init?.method === "POST") writes++;
        return next(input, init);
      },
    });
    try {
      expect((await env.app.inject("/v1/public/clinics")).statusCode).toBe(200);
      const result = await env.app.inject({
        method: "POST",
        url: "/v1/public/clinics/test-beta/first-appointment",
        headers: { "idempotency-key": "synthetic-pilot-guard" },
        payload: {
          branchId: 201,
          doctorId: 2101,
          serviceIds: [2201],
          day: "2026-12-30",
          time: "10:00",
          patient: {
            fullName: "Синтетический Пациент",
            birthDate: "2000-01-01",
            sex: "female",
            phone: "77000000099",
            iin: "000000000778",
            resident: true,
            consent: true,
          },
        },
      });
      expect(result.statusCode).toBe(501);
      expect(writes).toBe(0);
    } finally {
      await env.close();
    }
  });
});
