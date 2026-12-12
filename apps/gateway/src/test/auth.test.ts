import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  AuthResponseSchema,
  ClinicsResponseSchema,
  HealthResponseSchema,
  InboxResponseSchema,
  MeSchema,
  PatientProfileResponseSchema,
  type AuthResponse,
} from "@mydoc/shared";
import { encryptSecret } from "../lib/crypto";
import { ADMIN_KEY, createHarness, PHONES, TEST_TOKENS, testConfig } from "./harness";

let h: Awaited<ReturnType<typeof createHarness>>;

beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

const clinicIds = (body: unknown) => ClinicsResponseSchema.parse(body).clinics.map((c) => c.id);

describe("meta", () => {
  it("reports health and per-clinic capabilities", async () => {
    const health = await h.app.inject({ url: "/health" });
    expect(HealthResponseSchema.parse(health.json())).toMatchObject({
      status: "ok",
      authProvider: "demo",
    });
    const caps = await h.app.inject({ url: "/v1/meta/capabilities" });
    expect(caps.json().clinics.alpha).toMatchObject({
      booking: "live",
      protocols: "demo",
      bonuses: "demo",
      onlinePayment: "unavailable",
    });
  });

  it("publishes the OpenAPI document of our API", async () => {
    const res = await h.app.inject({ url: "/docs/json" });
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json().paths)).toEqual(
      expect.arrayContaining(["/v1/auth/patient/login", "/v1/me", "/v1/clinics"]),
    );
  });
});

describe("patient login (ТЗ 2.1, 2.4, 3.1)", () => {
  it("logs in by phone + password and links existing cards by IIN in every clinic", async () => {
    const auth = await h.login("patient", PHONES.p1);
    AuthResponseSchema.parse(auth);
    expect(auth.me.roles).toEqual(["patient"]);
    expect(auth.me.memberships.map((m) => m.clinicId).sort()).toEqual(["alpha", "beta"]);
    expect(auth.me.phoneMasked).toBe("+7 700 ••• •• 01");
    expect(JSON.stringify(auth)).not.toContain("000000000101");
  });

  it("shows only clinics with the patient's card for records, all clinics for booking", async () => {
    const p2 = await h.login("patient", PHONES.p2);
    expect(
      clinicIds((await h.get("/v1/clinics?purpose=records", p2.tokens.accessToken)).json()),
    ).toEqual(["alpha"]);
    expect(
      clinicIds((await h.get("/v1/clinics?purpose=booking", p2.tokens.accessToken)).json()).sort(),
    ).toEqual(["alpha", "beta"]);
  });

  it("returns branches with addresses from the registry", async () => {
    const p1 = await h.login("patient", PHONES.p1);
    const { clinics } = ClinicsResponseSchema.parse(
      (await h.get("/v1/clinics", p1.tokens.accessToken)).json(),
    );
    const alpha = clinics.find((c) => c.id === "alpha")!;
    expect(alpha.source).toBe("mock");
    expect(alpha.branches.map((b) => b.shortName)).toEqual(["Центр", "Северный"]);
    expect(alpha.branches[0]!.address).toContain("демо-адрес");
  });

  it("gives the same answer for a wrong password and an unknown phone", async () => {
    const wrong = await h.app.inject({
      method: "POST",
      url: "/v1/auth/patient/login",
      payload: { phone: PHONES.p1, password: "nope" },
    });
    const unknown = await h.app.inject({
      method: "POST",
      url: "/v1/auth/patient/login",
      payload: { phone: "+7 701 111 11 11", password: "demo1234" },
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(ApiErrorSchema.parse(wrong.json()).error.message).toBe(unknown.json().error.message);
  });

  it("refuses patient login for a doctor-only account", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: "/v1/auth/patient/login",
      payload: { phone: PHONES.d1, password: "demo1234" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("validates the request body with field errors", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: "/v1/auth/patient/login",
      payload: { phone: "1" },
    });
    expect(res.statusCode).toBe(400);
    const body = ApiErrorSchema.parse(res.json());
    expect(body.error.code).toBe("VALIDATION");
    expect(Object.keys(body.error.fields ?? {})).toEqual(
      expect.arrayContaining(["phone", "password"]),
    );
  });
});

describe("doctor login and clinic isolation (ТЗ 2.2, 3.2, 11.3)", () => {
  it("sees only clinics where access was granted", async () => {
    const d1 = await h.login("doctor", PHONES.d1);
    expect(d1.me.roles).toEqual(["doctor"]);
    expect(clinicIds((await h.get("/v1/clinics", d1.tokens.accessToken)).json())).toEqual([
      "alpha",
    ]);
    const d3 = await h.login("doctor", PHONES.d3);
    expect(clinicIds((await h.get("/v1/clinics", d3.tokens.accessToken)).json())).toEqual(["beta"]);
  });

  it("logs in with a one-time code only after it was requested", async () => {
    const verify = (code: string) =>
      h.app.inject({
        method: "POST",
        url: "/v1/auth/doctor/otp/verify",
        payload: { phone: PHONES.d1, code },
      });
    expect((await verify("000000")).statusCode).toBe(401);
    const requested = await h.app.inject({
      method: "POST",
      url: "/v1/auth/doctor/otp/request",
      payload: { phone: PHONES.d1 },
    });
    expect(requested.json()).toMatchObject({ sent: true, channel: "whatsapp" });
    expect(requested.json().demoHint).toContain("000000");
    expect((await verify("123456")).statusCode).toBe(401);
    const ok = await verify("000000");
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as AuthResponse).me.activeRole).toBe("doctor");
    expect((await verify("000000")).statusCode).toBe(401);
  });

  it("answers an OTP request identically for unknown phones", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: "/v1/auth/doctor/otp/request",
      payload: { phone: "+7 701 222 22 22" },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe("two roles (ТЗ 2.3)", () => {
  it("switches roles without leaking memberships of the other role", async () => {
    const d2 = await h.login("doctor", PHONES.d2);
    expect(d2.me.roles.sort()).toEqual(["doctor", "patient"]);
    expect(d2.me.memberships.map((m) => m.clinicId).sort()).toEqual(["alpha", "beta"]);

    const switched = await h.app.inject({
      method: "POST",
      url: "/v1/me/active-role",
      headers: { authorization: `Bearer ${d2.tokens.accessToken}` },
      payload: { role: "patient" },
    });
    const asPatient = AuthResponseSchema.parse(switched.json());
    expect(asPatient.me.activeRole).toBe("patient");
    expect(asPatient.me.memberships.map((m) => `${m.role}:${m.clinicId}`)).toEqual([
      "patient:alpha",
    ]);

    // The token minted for the doctor role no longer works after the switch.
    expect((await h.get("/v1/me", d2.tokens.accessToken)).statusCode).toBe(401);
    expect(
      MeSchema.parse((await h.get("/v1/me", asPatient.tokens.accessToken)).json()).activeRole,
    ).toBe("patient");
  });

  it("never grants a role that was not proven at login", async () => {
    const p1 = await h.login("patient", PHONES.p1);
    const res = await h.app.inject({
      method: "POST",
      url: "/v1/me/active-role",
      headers: { authorization: `Bearer ${p1.tokens.accessToken}` },
      payload: { role: "doctor" },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("sessions (ТЗ 10.4, 10.7)", () => {
  it("rejects requests without a token", async () => {
    const res = await h.app.inject({ url: "/v1/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("UNAUTHORIZED");
  });

  it("rotates refresh tokens and revokes the session on reuse", async () => {
    const p1 = await h.login("patient", PHONES.p1);
    const refresh = (token: string) =>
      h.app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: token } });
    const first = await refresh(p1.tokens.refreshToken);
    expect(first.statusCode).toBe(200);
    const next = first.json().tokens;
    expect(next.refreshToken).not.toBe(p1.tokens.refreshToken);

    expect((await refresh(p1.tokens.refreshToken)).statusCode).toBe(401);
    expect((await h.get("/v1/me", next.accessToken)).statusCode).toBe(401);
    expect((await refresh(next.refreshToken)).statusCode).toBe(401);
  });

  it("logs out immediately", async () => {
    const p2 = await h.login("patient", PHONES.p2);
    const out = await h.app.inject({
      method: "POST",
      url: "/v1/auth/logout",
      headers: { authorization: `Bearer ${p2.tokens.accessToken}` },
    });
    expect(out.statusCode).toBe(204);
    expect((await h.get("/v1/me", p2.tokens.accessToken)).statusCode).toBe(401);
  });

  it("records consent to personal data processing", async () => {
    const p2 = await h.login("patient", PHONES.p2);
    const res = await h.app.inject({
      method: "POST",
      url: "/v1/me/consent",
      headers: { authorization: `Bearer ${p2.tokens.accessToken}` },
      payload: { version: "2026-12-10" },
    });
    expect(MeSchema.parse(res.json()).consentAcceptedAt).not.toBeNull();
  });
});

describe("resilience", () => {
  it("still logs the patient in when one clinic's MyDoc is down", async () => {
    const harness = await createHarness({
      wrapFetch: (inner) =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          const auth = new Headers(init?.headers).get("authorization");
          if (auth === TEST_TOKENS.beta) throw new TypeError("fetch failed");
          return inner(input, init);
        }) as typeof fetch,
    });
    try {
      const p1 = await harness.login("patient", PHONES.p1);
      expect(p1.me.memberships.map((m) => m.clinicId)).toEqual(["alpha"]);
    } finally {
      await harness.close();
    }
  });

  it("limits login attempts per IP and phone", async () => {
    const harness = await createHarness({ config: { LOGIN_RATE_LIMIT_PER_MIN: "10" } });
    try {
      let last = 0;
      for (let i = 0; i < 11; i += 1) {
        last = (
          await harness.app.inject({
            method: "POST",
            url: "/v1/auth/doctor/login",
            payload: { phone: PHONES.d1, password: "wrong" },
          })
        ).statusCode;
      }
      expect(last).toBe(429);
      // Another phone from the same IP is not blocked.
      const other = await harness.app.inject({
        method: "POST",
        url: "/v1/auth/doctor/login",
        payload: { phone: PHONES.d3, password: "demo1234" },
      });
      expect(other.statusCode).toBe(200);
    } finally {
      await harness.close();
    }
  });
});

describe("clinic onboarding without a release (ТЗ 1.2)", () => {
  const add = (
    key: string | undefined,
    token = TEST_TOKENS.alpha,
    patientSourceId: number | null = 3,
    id = "gamma",
  ) =>
    h.app.inject({
      method: "POST",
      url: "/v1/admin/clinics",
      headers: key ? { "x-admin-key": key } : {},
      payload: {
        id,
        name: "Клиника Гамма",
        baseUrl: "https://mock.test/api",
        token,
        patientSourceId,
      },
    });

  it("requires the admin key", async () => {
    expect((await add(undefined)).statusCode).toBe(403);
    expect((await add("wrong-key")).statusCode).toBe(403);
  });

  it("rejects a token MyDoc does not accept", async () => {
    const res = await add(ADMIN_KEY, "not-a-real-token");
    expect(res.statusCode).toBe(400);
  });

  it("connects a clinic at runtime and keeps the token out of every response", async () => {
    const res = await add(ADMIN_KEY);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      clinic: { id: "gamma", source: "mydoc" },
      branchesFound: 2,
      patientSourceId: 3,
    });
    expect(res.body).not.toContain(TEST_TOKENS.alpha);
    const caps = await h.app.inject({ url: "/v1/meta/capabilities" });
    expect(Object.keys(caps.json().clinics).sort()).toEqual(["alpha", "beta", "gamma"]);
    const stored = await h.deps.storage.clinics.get("gamma");
    expect(stored?.encryptedToken).not.toContain(TEST_TOKENS.alpha);
    expect(stored?.patientSourceId).toBe(3);
  });

  it.each([null, 999])(
    "rejects an ambiguous or unknown source (%s) before replacing a clinic",
    async (source) => {
      const res = await add(ADMIN_KEY, TEST_TOKENS.alpha, source);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.message).toContain("/patientsources");
      const stored = await h.deps.storage.clinics.get("gamma");
      expect(stored?.patientSourceId).toBe(3);
      expect((await h.deps.registry.branches("gamma")).map((branch) => branch.id)).toEqual([
        101, 102,
      ]);
    },
  );

  it("selects the sole available source and rejects an empty catalog", async () => {
    const subscriber = h.mock.store.bySubscriberToken(TEST_TOKENS.alpha)!;
    const original = subscriber.sources;
    try {
      subscriber.sources = [];
      const empty = await add(ADMIN_KEY, TEST_TOKENS.alpha, null, "source-check");
      expect(empty.statusCode).toBe(400);
      expect(await h.deps.storage.clinics.get("source-check")).toBeNull();

      subscriber.sources = [{ id: 17, name: "Мобильная запись" }];
      const single = await add(ADMIN_KEY, TEST_TOKENS.alpha, null, "gamma");
      expect(single.statusCode).toBe(201);
      expect(single.json().patientSourceId).toBe(17);
      expect((await h.deps.storage.clinics.get("gamma"))?.patientSourceId).toBe(17);
    } finally {
      subscriber.sources = original;
      expect((await add(ADMIN_KEY)).statusCode).toBe(201);
    }
  });

  it("lists connected clinics for the admin key only, without tokens or MIS addresses", async () => {
    const list = (key?: string) =>
      h.app.inject({ url: "/v1/admin/clinics", headers: key ? { "x-admin-key": key } : {} });
    expect((await list()).statusCode).toBe(403);
    expect((await list("wrong-key")).statusCode).toBe(403);
    const res = await list(ADMIN_KEY);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const clinics = res.json().clinics as Array<Record<string, unknown>>;
    expect(clinics.map((c) => c.id).sort()).toEqual(["alpha", "beta", "gamma"]);
    expect(clinics.find((c) => c.id === "gamma")).toMatchObject({
      name: "Клиника Гамма",
      source: "mydoc",
      status: "ok",
      branches: 2,
    });
    expect(res.body).not.toContain(TEST_TOKENS.alpha);
    expect(res.body).not.toContain("mock.test");
    expect(res.body).not.toContain("encryptedToken");
  });

  it("marks a clinic whose MIS does not answer instead of failing the whole list", async () => {
    await h.deps.storage.clinics.upsert({
      ...(await h.deps.storage.clinics.get("gamma"))!,
      id: "broken",
      name: "Клиника со старым токеном",
      encryptedToken: encryptSecret("revoked-token", h.deps.config.clinicTokenKey),
    });
    const res = await h.app.inject({
      url: "/v1/admin/clinics",
      headers: { "x-admin-key": ADMIN_KEY },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().clinics.find((c: { id: string }) => c.id === "broken")).toMatchObject({
      status: "unavailable",
      branches: null,
    });
  });

  it("serves the /admin page with a strict content security policy", async () => {
    const page = await h.app.inject({ url: "/admin" });
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(page.headers["x-frame-options"]).toBe("DENY");
    expect(page.body).toContain("Подключение клиники");
    expect(page.body).not.toContain(ADMIN_KEY);
    const script = await h.app.inject({ url: "/admin/app.js" });
    expect(script.statusCode).toBe(200);
    expect(script.headers["content-type"]).toContain("javascript");
    expect(script.body).toContain("/v1/admin/clinics");
  });
});

describe("admin surface without ADMIN_API_KEY", () => {
  it("does not exist: page, script and API all answer 404", async () => {
    const env = await createHarness({ config: { ADMIN_API_KEY: "" } });
    try {
      for (const url of ["/admin", "/admin/app.js", "/v1/admin/clinics"]) {
        const res = await env.app.inject({ url, headers: { "x-admin-key": "" } });
        expect(res.statusCode, url).toBe(404);
      }
      const post = await env.app.inject({
        method: "POST",
        url: "/v1/admin/clinics",
        payload: { id: "x", name: "Клиника", token: TEST_TOKENS.alpha },
      });
      expect(post.statusCode).toBe(404);
    } finally {
      await env.close();
    }
  });

  it("refuses a short admin key at startup", () => {
    expect(() => testConfig({ ADMIN_API_KEY: "short-key" })).toThrow(/ADMIN_API_KEY/);
  });
});

describe("live clinic from hosting variables (MYDOC_CLINIC_<ID>_*)", () => {
  it("offers live booking and keeps demo logins out of the real clinic's records", async () => {
    const liveRequests: string[] = [];
    const env = await createHarness({
      config: {
        MYDOC_CLINIC_MD_TEST_TOKEN: TEST_TOKENS.alpha,
        MYDOC_CLINIC_MD_TEST_NAME: "Клиника MD (тест MyDoc)",
        MYDOC_CLINIC_MD_TEST_CITY: "Астана",
        MYDOC_CLINIC_MD_TEST_URL: "https://live.test/api",
        MYDOC_CLINIC_MD_TEST_SOURCE_ID: "3",
      },
      wrapFetch: (fetch) => async (input, init) => {
        const url = new URL(String(input));
        if (url.hostname === "live.test") liveRequests.push(url.pathname);
        return fetch(input, init);
      },
    });
    try {
      const p2 = await env.login("patient", PHONES.p2);
      const token = p2.tokens.accessToken;
      expect(liveRequests).not.toContain("/api/patients");
      expect(p2.me.memberships.map((membership) => membership.clinicId)).toEqual(["alpha"]);
      const res = await env.get("/v1/clinics?purpose=booking", token);
      expect(clinicIds(res.json()).sort()).toEqual(["alpha", "beta", "md-test"]);
      const live = ClinicsResponseSchema.parse(res.json()).clinics.find((c) => c.id === "md-test")!;
      expect(live).toMatchObject({ name: "Клиника MD (тест MyDoc)", source: "mydoc" });
      expect(live.branches.length).toBeGreaterThan(0);
      expect(res.body).not.toContain(TEST_TOKENS.alpha);
      const stored = await env.deps.storage.clinics.get("md-test");
      expect(stored?.encryptedToken).not.toContain(TEST_TOKENS.alpha);
      expect(stored?.patientSourceId).toBe(3);

      // A stored link from an older release must not bypass the provider boundary.
      const [demoMembership] = await env.deps.storage.memberships.listByUser(
        p2.me.userId,
        "patient",
      );
      await env.deps.storage.memberships.replaceForRole(p2.me.userId, "patient", [
        demoMembership!,
        { ...demoMembership!, clinicId: "md-test" },
      ]);
      expect(clinicIds((await env.get("/v1/clinics?purpose=records", token)).json())).toEqual([
        "alpha",
      ]);
      const me = MeSchema.parse((await env.get("/v1/me", token)).json());
      expect(me.memberships.map((membership) => membership.clinicId)).toEqual(["alpha"]);
      expect((await env.get("/v1/patient/appointments?clinicId=md-test", token)).statusCode).toBe(
        403,
      );
      const profile = PatientProfileResponseSchema.parse(
        (await env.get("/v1/patient/profile", token)).json(),
      );
      expect(profile.cards.map((card) => card.clinicId)).toEqual(["alpha"]);

      const notice = {
        id: randomUUID(),
        userId: p2.me.userId,
        role: "patient" as const,
        clinicId: "md-test",
        kind: "visit.results" as const,
        title: "Результат",
        body: "Готов результат приёма",
        appointmentId: 1,
        offerId: null,
        day: null,
        time: null,
        createdAt: new Date(),
        readAt: null,
      };
      await env.deps.notifications.deliver(notice);
      expect(await env.deps.storage.inbox.list(p2.me.userId, "patient", 100)).toEqual([]);
      await env.deps.storage.inbox.add(notice);
      expect(InboxResponseSchema.parse((await env.get("/v1/inbox", token)).json()).items).toEqual(
        [],
      );
      expect(liveRequests).not.toContain("/api/patients");
      expect(liveRequests).not.toContain("/api/journal");
    } finally {
      await env.close();
    }
  });

  it("refuses a half-filled clinic without printing the token", async () => {
    await expect(
      createHarness({ config: { MYDOC_CLINIC_X_TOKEN: "secret-token-value-123" } }),
    ).rejects.toThrow(/MYDOC_CLINIC_X_\*: name: NAME is required/);
    await expect(
      createHarness({ config: { MYDOC_CLINIC_X_TOKEN: "secret-token-value-123" } }),
    ).rejects.not.toThrow(/secret-token-value-123/);
  });
});

describe("CORS for the web build", () => {
  it("allows the write methods the app uses", async () => {
    const cors = await createHarness({ config: { CORS_ORIGINS: "http://localhost:8081" } });
    try {
      for (const method of ["PUT", "PATCH", "DELETE"]) {
        const res = await cors.app.inject({
          method: "OPTIONS",
          url: "/v1/patient/clinics/alpha/appointments/1",
          headers: {
            origin: "http://localhost:8081",
            "access-control-request-method": method,
            "access-control-request-headers": "authorization,content-type,idempotency-key",
          },
        });
        expect(String(res.headers["access-control-allow-methods"])).toContain(method);
        expect(String(res.headers["access-control-allow-headers"]).toLowerCase()).toContain(
          "idempotency-key",
        );
      }
    } finally {
      await cors.close();
    }
  });
});
