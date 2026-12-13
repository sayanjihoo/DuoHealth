import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createClinicLimiter,
  MyDocClient,
  MyDocError,
  toAppError,
  type MyDocJournalRecord,
} from "@mydoc/mydoc-client";
import { addDaysToMyDocDate, generateStartTimes, todayInMyDoc } from "@mydoc/shared";
import { buildMockApp } from "./app";
import { DEMO_IIN } from "./seed";
import { createInjectFetch } from "./testing";

const TOKENS = { alpha: "test-alpha", beta: "test-beta" };
const app = buildMockApp({ tokens: TOKENS, publicBaseUrl: "http://mock.test" });
const fetchImpl = createInjectFetch(app);
const client = (token: string) =>
  new MyDocClient({
    baseUrl: "http://mock.test/api",
    token,
    clinicId: token,
    limiter: createClinicLimiter({ minTimeMs: 0 }),
    fetch: fetchImpl,
  });
const alpha = client(TOKENS.alpha);
const beta = client(TOKENS.beta);

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    if (error instanceof MyDocError) return toAppError(error).code;
    throw error;
  }
}

beforeAll(async () => {
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

describe("auth and tenancy", () => {
  it("rejects missing, unknown and Bearer-prefixed tokens with 401", async () => {
    for (const authorization of [undefined, "nope", `Bearer ${TOKENS.alpha}`]) {
      const res = await app.inject({
        url: "/api/branches",
        headers: authorization ? { authorization } : {},
      });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ IsSuccess: false, Data: null, Pagination: null });
    }
  });

  it("serves different data per subscriber token", async () => {
    const a = await alpha.branches();
    const b = await beta.branches();
    expect(a.items.map((x) => x.short_name)).toEqual(["Центр", "Северный"]);
    expect(b.items.map((x) => x.short_name)).toEqual(["Главный"]);
  });

  it("simulates the 1 request / 2 s limit when enabled", async () => {
    const limited = buildMockApp({
      tokens: TOKENS,
      publicBaseUrl: "http://x",
      enforceRateLimit: true,
    });
    const headers = { authorization: TOKENS.alpha };
    expect((await limited.inject({ url: "/api/countries", headers })).statusCode).toBe(200);
    expect((await limited.inject({ url: "/api/countries", headers })).statusCode).toBe(429);
    await limited.close();
  });
});

describe("documented methods respond with the envelope", () => {
  it("covers the read methods", async () => {
    const reads: Promise<unknown>[] = [
      alpha.branches(),
      alpha.branch(101),
      alpha.patients({ iin: DEMO_IIN.serikova }),
      alpha.patientSources(),
      alpha.services({ branch_id: 101 }),
      alpha.serviceCategories(),
      alpha.patientSeeing({ patient_id: 1501 }),
      alpha.journal({ patient_id: 1501 }),
      alpha.journalDataLog({ limit: 5 }),
      alpha.journalPayments({ client_id: 1501 }),
      alpha.cashboxes(),
      alpha.cashboxItems(),
      alpha.cashShifts(),
      alpha.worktime({ user_id: 1101, limit: 5 }),
      alpha.users({ branche_id: 101 }),
      alpha.positions(),
      alpha.userPositions(),
      alpha.paymentChecks({ patient_id: 1501 }),
      alpha.countries(),
      alpha.bookingServices({ branch_id: 101 }),
      alpha.bookingStaff({ branch_id: 101, service_ids: "1201" }),
      alpha.bookingAvailability({ branch_id: 101, service_ids: "1201", staff_id: 1101 }),
      alpha.reviews(),
      alpha.review(10101),
    ];
    const results = await Promise.allSettled(reads);
    const failed = results.filter((r) => r.status === "rejected");
    expect(
      failed.length,
      JSON.stringify(failed.map((f) => String((f as PromiseRejectedResult).reason))),
    ).toBe(0);
  });

  it("mirrors the live API where it differs from the docs (checked 10 Dec 2026)", async () => {
    const AUTH = { authorization: TOKENS.alpha };
    const live = await app.inject({ url: "/api/patientseeing?limit=1", headers: AUTH });
    expect(live.json().IsSuccess).toBe(true);
    const documented = await app.inject({ url: "/api/patient-seeing?limit=1", headers: AUTH });
    expect(documented.json().IsSuccess).toBe(false);
    const users = await app.inject({ url: "/api/users?branch_id=101", headers: AUTH });
    expect(users.json().Error).toMatch(/branche_id/);
  });

  it("finds the demo patient by phone in any spelling and by IIN", async () => {
    for (const phone of ["77000000001", "+7 700 000 00 01", "+77000000001"]) {
      const res = await alpha.patients({ phone });
      expect(res.items.map((p) => p.id)).toEqual([1501]);
    }
    expect((await beta.patients({ iin: DEMO_IIN.serikova })).items.map((p) => p.id)).toEqual([
      2501,
    ]);
    expect((await beta.patients({ iin: DEMO_IIN.petrov })).items).toEqual([]);
  });

  it("paginates the journal by cursor", async () => {
    const all = await alpha.journal({ master_id: 1101, limit: 10 }, { maxPages: 3 });
    expect(all.items.length).toBe(30);
    expect(all.truncated).toBe(true);
    const ids = all.items.map((r) => r.id);
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);
    const record = all.items[0] as MyDocJournalRecord;
    expect(typeof record.day).toBe("number");
    expect(record).toHaveProperty(["reg_from "]);
  });
});

describe("booking lifecycle", () => {
  let appointmentId = 0;
  let day = "";
  let time = "";

  it("lists online services, doctors and windows", async () => {
    const services = await alpha.bookingServices({ branch_id: 101 });
    expect(services.services.map((s) => s.name)).toContain("Консультация кардиолога");
    expect(services.services.map((s) => s.name)).not.toContain("Справка для бассейна");
    const cardio = services.services.find((s) => s.id === 1203)!;
    expect(cardio.minCost).toBe(13000);

    const staff = await alpha.bookingStaff({ branch_id: 101, service_ids: "1201" });
    expect(staff.map((s) => s.fullname)).toEqual(["Ахметова Айгерим Болатовна"]);

    const tomorrow = addDaysToMyDocDate(todayInMyDoc(), 1);
    const availability = await alpha.bookingAvailability({
      branch_id: 101,
      service_ids: "1201",
      staff_id: 1101,
      datetime: tomorrow,
    });
    expect(availability.date).toBe(tomorrow);
    expect(availability.min_duration).toBe(1200);
    const starts = generateStartTimes(availability.slots, availability.min_duration ?? 1200);
    expect(starts.length).toBeGreaterThan(0);
    day = tomorrow;
    time = starts[0]!.time;
  });

  it("creates an appointment for an existing patient (scenario A)", async () => {
    const created = await alpha.createAppointment({
      branch_id: 101,
      master_id: 1101,
      service_ids: "1201",
      day,
      time_from: time,
      country_id: 1,
      source: 1,
      cl_id: 1502,
    });
    expect(created).toMatchObject({
      day,
      time_from: time,
      patient_id: 1502,
      is_new_patient: false,
      total_cost: 8000,
    });
    appointmentId = created.id;
    const journal = await alpha.journal({ id: appointmentId });
    expect(journal.items[0]).toMatchObject({ patient_id: 1502, rec_status: 1, status: 1 });
  });

  it("refuses double booking and rule violations with documented errors", async () => {
    const base = {
      branch_id: 101,
      master_id: 1101,
      service_ids: "1201",
      day,
      time_from: time,
      country_id: 1,
      source: 1,
    };
    expect(await codeOf(alpha.createAppointment({ ...base, cl_id: 1501 }))).toBe("SLOT_TAKEN");
    expect(
      await codeOf(alpha.createAppointment({ ...base, time_from: "23:00", cl_id: 1501 })),
    ).toBe("NO_WINDOW");
    expect(
      await codeOf(alpha.createAppointment({ ...base, service_ids: "1202", cl_id: 1501 })),
    ).toBe("SERVICE_UNAVAILABLE");
    expect(await codeOf(alpha.createAppointment({ ...base, cl_id: 1511 }))).toBe(
      "NO_ONLINE_ACCESS",
    );
    expect(await codeOf(alpha.createAppointment({ ...base, cl_id: 1512 }))).toBe(
      "PATIENT_BLACKLISTED",
    );
    expect(await codeOf(alpha.createAppointment({ ...base, cl_id: 999999 }))).toBe("NOT_FOUND");
  });

  it("finds the existing card by IIN instead of creating a duplicate (scenario B)", async () => {
    const availability = await alpha.bookingAvailability({
      branch_id: 101,
      service_ids: "1204",
      staff_id: 1103,
    });
    if (!availability.date) throw new Error("Expected a seeded booking day");
    const start = generateStartTimes(availability.slots, availability.min_duration ?? 900)[0]!;
    const created = await alpha.createAppointment({
      branch_id: 101,
      master_id: 1103,
      service_ids: "1204",
      day: availability.date,
      time_from: start.time,
      country_id: 1,
      source: 1,
      cl_name: "Петров Алексей Викторович",
      cl_dob: "03.09.1988",
      cl_sex: 1,
      cl_phone: "77000000002",
      cl_resident: 1,
      cl_iin: DEMO_IIN.petrov,
    });
    expect(created).toMatchObject({ patient_id: 1502, is_new_patient: false });
    expect((await alpha.patients({ iin: DEMO_IIN.petrov })).items).toHaveLength(1);
  });

  it("reschedules, then cancels idempotently, and logs 14/15/16", async () => {
    const availability = await alpha.bookingAvailability({
      branch_id: 101,
      service_ids: "1201",
      staff_id: 1101,
      datetime: day,
    });
    const later = generateStartTimes(availability.slots, 1200).at(-1)!;
    const moved = await alpha.rescheduleAppointment(appointmentId, { day, time_from: later.time });
    expect(moved.old.time_from).toBe(time);
    expect(moved.time_from).toBe(later.time);

    const first = await alpha.cancelAppointment(appointmentId, { branch_id: 101, comment: "Тест" });
    const second = await alpha.cancelAppointment(appointmentId, { branch_id: 101 });
    expect(second).toEqual(first);
    expect(await codeOf(alpha.rescheduleAppointment(appointmentId, { time_from: time }))).toBe(
      "APPOINTMENT_CANCELLED",
    );

    const log = await alpha.journalDataLog({ jr_id: appointmentId });
    expect(log.data.map((e) => e.operation_type)).toEqual([14, 15, 16]);
  });

  it("keeps clinics isolated: alpha appointments are invisible to beta", async () => {
    expect((await beta.journal({ id: appointmentId })).items).toEqual([]);
    expect(await codeOf(beta.cancelAppointment(appointmentId, { branch_id: 101 }))).toBe(
      "NOT_FOUND",
    );
  });
});

describe("proposed methods (demo)", () => {
  const put = (journalId: number, body: object) =>
    app.inject({
      method: "PUT",
      url: `/api/x-proposed/protocols/${journalId}`,
      headers: { authorization: TOKENS.alpha, "content-type": "application/json" },
      payload: JSON.stringify(body),
    });

  it("lists templates with the demo flag", async () => {
    const res = await app.inject({
      url: "/api/x-proposed/protocol-templates",
      headers: { authorization: TOKENS.alpha },
    });
    expect(res.json()).toMatchObject({ IsSuccess: true, demo: true });
    expect(res.json().Data.map((t: { name: string }) => t.name)).toEqual([
      "Консультативный приём",
      "УЗИ органов брюшной полости",
      "Справка",
    ]);
  });

  it("validates required fields and makes the saved protocol readable via /patientseeing", async () => {
    const row = (await alpha.journal({ master_id: 1101, patient_id: 1502, rec_status: 1 }))
      .items[0]!;
    const invalid = await put(row.id, {
      template_id: 1,
      author_id: 1101,
      status: "final",
      values: {},
    });
    expect(invalid.json()).toMatchObject({
      IsSuccess: false,
      fields: { complaints: "Обязательное поле" },
    });

    const wrongDoctor = await put(row.id, {
      template_id: 1,
      author_id: 1102,
      status: "draft",
      values: {},
    });
    expect(wrongDoctor.json().IsSuccess).toBe(false);

    const saved = await put(row.id, {
      template_id: 1,
      author_id: 1101,
      status: "final",
      values: {
        complaints: "Демо",
        allergy: "Не уточнён",
        conclusion: "Демо-заключение",
        temperature: 36.6,
      },
    });
    expect(saved.json()).toMatchObject({ IsSuccess: true, demo: true, Data: { status: "final" } });
    const seeing = await alpha.patientSeeing({ id: saved.json().Data.seeing_id });
    expect(seeing.items[0]!.details.map((d) => d.group_name)).toEqual([
      "Жалобы",
      "Анамнез",
      "Объективный осмотр",
      "Заключение",
    ]);
  });
});

describe("demo pages", () => {
  it("renders the demo MIS page with a clear stub banner", async () => {
    const res = await app.inject({ url: "/demo-mis" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("ЗАГЛУШКА");
  });
});
