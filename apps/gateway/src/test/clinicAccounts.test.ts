import { afterEach, describe, expect, it } from "vitest";
import { todayInMyDoc, type AuthResponse } from "@mydoc/shared";
import { loadConfig } from "../config";
import { createHarness, TEST_TOKENS, testConfig } from "./harness";

/**
 * The mock MyDoc answers on https://live.test as a LIVE clinic «md»: the gateway treats it exactly
 * like api.my-doc.kz (source mydoc, no demo data, no demo accounts).
 */
const LIVE = {
  AUTH_PROVIDER: "mydoc",
  DEMO_SEED_CLINICS: "false",
  MYDOC_CLINIC_MD_TOKEN: TEST_TOKENS.alpha,
  MYDOC_CLINIC_MD_NAME: "MD",
  MYDOC_CLINIC_MD_URL: "https://live.test/api",
  MYDOC_CLINIC_MD_SOURCE_ID: "1",
  // Patient card 1501 in the mock has phone +7 700 000 00 01.
  MYDOC_ACCOUNT_PATIENT_ROLE: "patient",
  MYDOC_ACCOUNT_PATIENT_CLINIC: "md",
  MYDOC_ACCOUNT_PATIENT_PHONE: "+7 (700) 000-00-01",
  MYDOC_ACCOUNT_PATIENT_PASSWORD: "clinic-issued-1",
  // Doctor: MyDoc user 1103 (cardiologist), signs in with a Russian number.
  MYDOC_ACCOUNT_DOCTOR_ROLE: "doctor",
  MYDOC_ACCOUNT_DOCTOR_CLINIC: "md",
  MYDOC_ACCOUNT_DOCTOR_PHONE: "+7 999 000 00 61",
  MYDOC_ACCOUNT_DOCTOR_PASSWORD: "clinic-issued-2",
  MYDOC_ACCOUNT_DOCTOR_USER_ID: "1103",
};

let h: Awaited<ReturnType<typeof createHarness>> | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const login = (kind: "patient" | "doctor", phone: string, password: string) =>
  h!.app.inject({ method: "POST", url: `/v1/auth/${kind}/login`, payload: { phone, password } });

describe("sign-in of clinic-issued accounts bound to live MyDoc records", () => {
  it("signs the patient in to their own MyDoc card and reads their visits from /journal", async () => {
    const seen: string[] = [];
    h = await createHarness({
      config: LIVE,
      wrapFetch: (f) =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          const url = new URL(String(input));
          seen.push(`${url.host}${url.pathname}`);
          return f(input, init);
        }) as typeof fetch,
    });
    const res = await login("patient", "77000000001", "clinic-issued-1");
    expect(res.statusCode).toBe(200);
    const auth = res.json() as AuthResponse;
    expect(auth.me.roles).toEqual(["patient"]);
    // The name comes from the MyDoc card, not from the gateway.
    expect(auth.me.displayName).toBe("Серикова Динара Ержановна");
    expect(seen).toContain("live.test/api/patients");

    const visits = await h.get("/v1/patient/appointments?scope=past", auth.tokens.accessToken);
    expect(visits.statusCode).toBe(200);
    const items = (visits.json() as { appointments: { place: { clinicId: string } }[] })
      .appointments;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((a) => a.place.clinicId === "md")).toBe(true);

    // A live clinic: nothing is labelled or served as demo.
    const meta = await h.app.inject({ method: "GET", url: "/v1/meta/capabilities" });
    const caps = meta.json() as { authProvider: string; clinics: Record<string, unknown> };
    expect(caps.authProvider).toBe("mydoc");
    expect(Object.keys(caps.clinics)).toEqual(["md"]);
  });

  it("answers CAPABILITY_UNAVAILABLE for documents, labs and images of a live clinic — no samples", async () => {
    h = await createHarness({ config: LIVE });
    const auth = (await login("patient", "77000000001", "clinic-issued-1")).json() as AuthResponse;
    const files = await h.get("/v1/patient/clinics/md/files", auth.tokens.accessToken);
    expect(files.statusCode).toBe(501);
    expect((files.json() as { error: { code: string } }).error.code).toBe("CAPABILITY_UNAVAILABLE");

    const meta = await h.app.inject({ method: "GET", url: "/v1/meta/capabilities" });
    const md = (meta.json() as { clinics: Record<string, Record<string, string>> }).clinics.md!;
    for (const key of ["documents", "labResults", "media", "protocols"])
      expect(md[key]).toBe("unavailable");
    expect(md.records).toBe("live");
  });

  it("renews the 30-minute live link on refresh, and lets it lapse when MyDoc refuses", async () => {
    let now = Date.now();
    let misDown = false;
    h = await createHarness({
      config: LIVE,
      now: () => now,
      wrapFetch: (f) =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          const url = new URL(String(input));
          if (misDown && url.pathname.endsWith("/patients"))
            return new Response(null, { status: 503 });
          return f(input, init);
        }) as typeof fetch,
    });
    const memberships = async (token: string) =>
      ((await h!.get("/v1/me", token)).json() as { memberships: { clinicId: string }[] })
        .memberships;
    const first = (await login("patient", "77000000001", "clinic-issued-1")).json() as AuthResponse;
    expect(await memberships(first.tokens.accessToken)).toMatchObject([{ clinicId: "md" }]);

    // 31 minutes later the link is stale; a refresh re-checks the card in MyDoc and renews it.
    now += 31 * 60_000;
    const renewed = await h.app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: first.tokens.refreshToken },
    });
    expect(renewed.statusCode).toBe(200);
    const second = (renewed.json() as { tokens: AuthResponse["tokens"] }).tokens;
    expect(await memberships(second.accessToken)).toMatchObject([{ clinicId: "md" }]);

    // MyDoc down at the next refresh: the session continues, but no stale access to records.
    now += 31 * 60_000;
    misDown = true;
    const lapsed = await h.app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: second.refreshToken },
    });
    expect(lapsed.statusCode).toBe(200);
    const third = (lapsed.json() as { tokens: AuthResponse["tokens"] }).tokens;
    expect(await memberships(third.accessToken)).toEqual([]);
  });

  it("refuses a wrong password, an unknown phone and the wrong role alike", async () => {
    h = await createHarness({ config: LIVE });
    for (const [kind, phone, password] of [
      ["patient", "77000000001", "wrong-password"],
      ["patient", "77000000099", "clinic-issued-1"],
      ["doctor", "77000000001", "clinic-issued-1"],
    ] as const) {
      const res = await login(kind, phone, password);
      expect(res.statusCode).toBe(401);
    }
  });

  it("signs the doctor in to their MyDoc user and opens their real schedule", async () => {
    h = await createHarness({ config: LIVE });
    const res = await login("doctor", "+7 999 000 00 61", "clinic-issued-2");
    expect(res.statusCode).toBe(200);
    const auth = res.json() as AuthResponse;
    expect(auth.me.roles).toEqual(["doctor"]);
    expect(auth.me.displayName).toBe("Нурланов Ерлан Маратович");
    const schedule = await h.get(
      `/v1/doctor/clinics/md/schedule?date=${todayInMyDoc()}`,
      auth.tokens.accessToken,
    );
    expect(schedule.statusCode).toBe(200);
    // Another clinic's schedule stays closed.
    const foreign = await h.get(
      `/v1/doctor/clinics/alpha/schedule?date=${todayInMyDoc()}`,
      auth.tokens.accessToken,
    );
    expect(foreign.statusCode).toBeGreaterThanOrEqual(400);
  });

  it("keeps a DuoHealth protocol draft for a live clinic, labelled, never as final", async () => {
    h = await createHarness({ config: LIVE });
    const auth = (
      await login("doctor", "+7 999 000 00 61", "clinic-issued-2")
    ).json() as AuthResponse;
    const t = auth.tokens.accessToken;
    // Any visit of this doctor in the next weeks.
    let visitId: number | undefined;
    for (let d = -7; d < 21 && visitId === undefined; d++) {
      const day = new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
      const res = await h.get(`/v1/doctor/clinics/md/schedule?date=${day}`, t);
      const items = (res.json() as { items?: { id: number; status: string }[] }).items ?? [];
      visitId = items.find((i) => i.status !== "cancelled")?.id;
    }
    expect(visitId).toBeDefined();
    const visit = await h.get(`/v1/doctor/clinics/md/appointments/${visitId}`, t);
    expect(
      (visit.json() as { appointment: { actions: { protocol: string } } }).appointment.actions,
    ).toMatchObject({ protocol: "edit" });

    const templates = await h.get("/v1/doctor/clinics/md/protocol-templates", t);
    const list = templates.json() as { mode: string; templates: { id: number; name: string }[] };
    expect(list.mode).toBe("draft");
    expect(list.templates.every((x) => x.name.includes("шаблон DuoHealth"))).toBe(true);

    const url = `/v1/doctor/clinics/md/appointments/${visitId}/protocol`;
    const put = (status: "draft" | "final") =>
      h!.app.inject({
        method: "PUT",
        url,
        headers: { authorization: `Bearer ${t}`, "idempotency-key": `p-${status}-${visitId}` },
        payload: { templateId: list.templates[0]!.id, status, values: { complaints: "Синтетика" } },
      });
    const draft = await put("draft");
    expect(draft.statusCode).toBe(200);
    expect(draft.json()).toMatchObject({ protocol: { status: "draft", mode: "draft" } });
    expect((await h.get(url, t)).json()).toMatchObject({ protocol: { mode: "draft" } });

    // «Итоговый» would mean «saved in MyDoc»: refused while MyDoc has no method.
    const final = await put("final");
    expect(final.statusCode).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(final.json())).toContain("CAPABILITY_UNAVAILABLE");

    // The MIS capability stays honest: protocols are not available in MyDoc.
    const caps = (await h.app.inject({ method: "GET", url: "/v1/meta/capabilities" })).json() as {
      clinics: { md: { protocols: string } };
    };
    expect(caps.clinics.md.protocols).toBe("unavailable");
  });

  it("finds the doctor by their MyDoc login (phone) when no USER_ID is configured", async () => {
    const byLogin = { ...LIVE } as Record<string, string>;
    delete byLogin.MYDOC_ACCOUNT_DOCTOR_USER_ID;
    const asked: string[] = [];
    h = await createHarness({
      config: byLogin,
      wrapFetch: (f) =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          const url = new URL(String(input));
          if (!url.pathname.endsWith("/users") || !url.searchParams.has("username")) {
            return f(input, init);
          }
          asked.push(url.searchParams.get("username")!);
          // MyDoc keeps the staff login in `username`; here it is spelled with a plus.
          const matches = url.searchParams.get("username") === "+79990000061";
          return Response.json({
            IsSuccess: true,
            Error: null,
            Data: matches
              ? [
                  { id: 1103, fullname: "Нурланов Ерлан Маратович", username: "+79990000061" },
                  { id: 1199, fullname: "Другой сотрудник", username: "+799900000612" },
                ]
              : [],
            Pagination: null,
          });
        }) as typeof fetch,
    });
    const res = await login("doctor", "+7 999 000 00 61", "clinic-issued-2");
    expect(res.statusCode).toBe(200);
    const auth = res.json() as AuthResponse;
    expect(auth.me.displayName).toBe("Нурланов Ерлан Маратович");
    expect(asked).toEqual(["79990000061", "+79990000061"]);
  });

  it("gives no access when the phone finds several cards", async () => {
    h = await createHarness({
      config: LIVE,
      wrapFetch: (f) =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          const res = await f(input, init);
          if (!new URL(String(input)).pathname.endsWith("/patients")) return res;
          const body = (await res.json()) as { Data: { id: number }[] };
          // A second card with the same phone (a family member, a duplicate).
          body.Data = body.Data.flatMap((p) => [p, { ...p, id: p.id + 90_000 }]);
          return Response.json(body);
        }) as typeof fetch,
    });
    const res = await login("patient", "77000000001", "clinic-issued-1");
    expect(res.statusCode).toBe(403);
    expect(JSON.stringify(res.json())).toContain("несколько карточек");
  });

  it("finds the card by ИИН first (ТЗ 2.4) and never returns the ИИН to the app", async () => {
    const queries: string[] = [];
    h = await createHarness({
      config: { ...LIVE, MYDOC_ACCOUNT_PATIENT_IIN: "000000000101" },
      wrapFetch: (f) =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          const url = new URL(String(input));
          if (url.pathname.endsWith("/patients")) queries.push(url.search);
          return f(input, init);
        }) as typeof fetch,
    });
    const res = await login("patient", "77000000001", "clinic-issued-1");
    expect(res.statusCode).toBe(200);
    expect(queries[0]).toContain("iin=000000000101");
    expect(JSON.stringify(res.json())).not.toContain("000000000101");
    expect((res.json() as AuthResponse).me.displayName).toBe("Серикова Динара Ержановна");
  });

  it("refuses an ИИН card whose phone is not the login phone", async () => {
    h = await createHarness({
      // ИИН of another synthetic patient (Petrov): his card has another phone.
      config: { ...LIVE, MYDOC_ACCOUNT_PATIENT_IIN: "000000000202" },
    });
    const res = await login("patient", "77000000001", "clinic-issued-1");
    expect(res.statusCode).toBe(403);
    expect(JSON.stringify(res.json())).not.toContain("000000000202");
  });

  it("picks the ИИН card when the phone also finds a relative's card", async () => {
    h = await createHarness({
      config: { ...LIVE, MYDOC_ACCOUNT_PATIENT_IIN: "000000000101" },
      wrapFetch: (f) =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          const res = await f(input, init);
          if (!new URL(String(input)).pathname.endsWith("/patients")) return res;
          const body = (await res.json()) as { Data: { id: number; iin: string }[] };
          // A relative's card with the same phone but another ИИН.
          body.Data = body.Data.flatMap((p) => [
            p,
            { ...p, id: p.id + 90_000, iin: "999999999999" },
          ]);
          return Response.json(body);
        }) as typeof fetch,
    });
    const res = await login("patient", "77000000001", "clinic-issued-1");
    expect(res.statusCode).toBe(200);
  });

  it("says MyDoc is unavailable instead of «wrong password» when MyDoc does not answer", async () => {
    h = await createHarness({
      config: LIVE,
      wrapFetch: (f) =>
        (async (input: string | URL | Request, init?: RequestInit) =>
          new URL(String(input)).pathname.endsWith("/patients")
            ? Response.json({ IsSuccess: false, Error: "down", Data: null, Pagination: null })
            : f(input, init)) as typeof fetch,
    });
    const res = await login("patient", "77000000001", "clinic-issued-1");
    expect(res.statusCode).toBe(502);
    expect(JSON.stringify(res.json())).toContain("MYDOC_UNAVAILABLE");
  });

  it("refuses OTP: WhatsApp codes are not connected to MyDoc", async () => {
    h = await createHarness({ config: LIVE });
    const res = await h.app.inject({
      method: "POST",
      url: "/v1/auth/doctor/otp/request",
      payload: { phone: "+7 999 000 00 61" },
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
  });
});

describe("configuration of the live stand", () => {
  const base = {
    ...LIVE,
    DEPLOYMENT_PROFILE: "live-demo",
    STORAGE: "memory",
    MYDOC_MIN_TIME_MS: "2000",
  };

  it("accepts the live-demo profile with a real clinic and accounts", () => {
    const config = testConfig(base);
    expect(config.profile).toBe("live-demo");
    expect(config.accounts.map((a) => `${a.role}:${a.phone}`)).toEqual([
      "doctor:79990000061",
      "patient:77000000001",
    ]);
  });

  it("keeps sessions in PostgreSQL on live-demo when a database is attached", () => {
    const config = testConfig({
      ...base,
      STORAGE: "postgres",
      DATABASE_URL: "postgres://user:pass@db.internal:5432/duohealth",
    });
    expect(config.storage).toBe("postgres");
    expect(() => testConfig({ ...base, STORAGE: "postgres" })).toThrow(/DATABASE_URL/);
  });

  it("rejects an ИИН that is not 12 digits or set for a doctor, without echoing it", () => {
    expect(() => testConfig({ ...base, MYDOC_ACCOUNT_PATIENT_IIN: "12345" })).toThrow(/12 digits/);
    expect(() => testConfig({ ...base, MYDOC_ACCOUNT_DOCTOR_IIN: "000000000101" })).toThrow(
      /patients only/,
    );
  });

  it("refuses synthetic clinics, guest writes or missing accounts on live-demo", () => {
    expect(() => testConfig({ ...base, DEMO_SEED_CLINICS: "true" })).toThrow(/live-demo/);
    expect(() => testConfig({ ...base, MYDOC_ALLOW_FIRST_BOOKING: "true" })).toThrow(/live-demo/);
    const noAccounts = Object.fromEntries(
      Object.entries(base).filter(([k]) => !k.startsWith("MYDOC_ACCOUNT_")),
    );
    expect(() => testConfig(noAccounts)).toThrow(/live-demo/);
  });

  it("never echoes a password and checks every account", () => {
    const run = (extra: Record<string, string>) => () => testConfig({ ...LIVE, ...extra });
    let message = "";
    try {
      run({ MYDOC_ACCOUNT_PATIENT_PHONE: "not-a-phone" })();
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/MYDOC_ACCOUNT_PATIENT_/);
    expect(message).not.toContain("clinic-issued-1");
    expect(run({ MYDOC_ACCOUNT_DOCTOR_USER_ID: "abc" })).toThrow(/MYDOC_ACCOUNT_DOCTOR_/);
    expect(run({ MYDOC_ACCOUNT_PATIENT_CLINIC: "elsewhere" })).toThrow(/names no MYDOC_CLINIC/);
    expect(() =>
      loadConfig({
        JWT_SECRET: "x".repeat(40),
        CLINIC_TOKEN_ENC_KEY: "y".repeat(40),
        MYDOC_CLINIC_MD_TOKEN: TEST_TOKENS.alpha,
        MYDOC_CLINIC_MD_NAME: "MD",
        MYDOC_ACCOUNT_P_ROLE: "patient",
        MYDOC_ACCOUNT_P_CLINIC: "md",
        MYDOC_ACCOUNT_P_PHONE: "77000000001",
        MYDOC_ACCOUNT_P_PASSWORD: "secret-pw",
      }),
    ).toThrow(/AUTH_PROVIDER=mydoc/);
  });
});
