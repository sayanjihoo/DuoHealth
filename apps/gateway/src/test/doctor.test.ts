import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  AppointmentResponseSchema,
  AvailabilityResponseSchema,
  DoctorAppointmentResponseSchema,
  myDocDayTimeToDate,
  secondsToHHMM,
  PatientHistoryResponseSchema,
  ProtocolResponseSchema,
  ScheduleResponseSchema,
  TemplateResponseSchema,
  TemplatesResponseSchema,
  VisitResponseSchema,
  VisitsResponseSchema,
  type AuthResponse,
  type Appointment,
} from "@mydoc/shared";
import { createHarness, PHONES, TEST_TOKENS } from "./harness";

type Harness = Awaited<ReturnType<typeof createHarness>>;

let h: Harness;
let p1: AuthResponse;
let d1: AuthResponse;
let d2: AuthResponse;
let d3: AuthResponse;
let booked: Appointment;

const send = (method: "PUT" | "POST", url: string, token: string, payload: object, extra = {}) =>
  h.app.inject({ method, url, headers: { authorization: `Bearer ${token}`, ...extra }, payload });

/** P1 books a cardiology consultation with Нурланов (D2, master 1103) in «Альфа». */
async function bookWithD2(harness: Harness, token: string): Promise<Appointment> {
  const base = "/v1/patient/clinics/alpha/availability?branchId=101&serviceIds=1203&doctorId=1103";
  const first = AvailabilityResponseSchema.parse((await harness.get(base, token)).json());
  const day = first.availableDates[1] ?? first.date;
  const avail = AvailabilityResponseSchema.parse(
    (await harness.get(`${base}&date=${day}`, token)).json(),
  );
  const res = await harness.app.inject({
    method: "POST",
    url: "/v1/patient/clinics/alpha/appointments",
    headers: { authorization: `Bearer ${token}`, "idempotency-key": `doc-test-${Date.now()}` },
    payload: { branchId: 101, serviceIds: [1203], doctorId: 1103, day, time: avail.times[0]!.time },
  });
  expect(res.statusCode).toBe(201);
  return AppointmentResponseSchema.parse(res.json()).appointment;
}

beforeAll(async () => {
  h = await createHarness();
  p1 = await h.login("patient", PHONES.p1);
  d1 = await h.login("doctor", PHONES.d1);
  d2 = await h.login("doctor", PHONES.d2);
  d3 = await h.login("doctor", PHONES.d3);
  booked = await bookWithD2(h, p1.tokens.accessToken);
});
afterAll(async () => {
  await h.close();
});

describe("scenario 11.2 — doctor (ТЗ 5.1–5.9)", () => {
  it("applies narrowed and revoked branch permissions to an existing session", async () => {
    const id = d2.me.userId;
    const token = d2.tokens.accessToken;
    const original = await h.deps.storage.memberships.listByUser(id, "doctor");
    const record = original.find((entry) => entry.clinicId === "alpha")!;
    const schedule = `/v1/doctor/clinics/alpha/schedule?date=${booked.day}&branchId=${booked.place.branchId}`;
    expect((await h.get(schedule, token)).statusCode).toBe(200);
    try {
      await h.deps.storage.memberships.replaceForRole(id, "doctor", [
        { ...record, branchIds: [booked.place.branchId + 1] },
      ]);
      expect((await h.get(schedule, token)).statusCode).toBe(403);
      await h.deps.storage.memberships.replaceForRole(id, "doctor", []);
      expect((await h.get(schedule, token)).statusCode).toBe(403);
    } finally {
      await h.deps.storage.memberships.replaceForRole(id, "doctor", original);
    }
  });

  it("sees the visit the patient just booked in the app, with patient and service", async () => {
    const res = await h.get(
      `/v1/doctor/clinics/alpha/schedule?date=${booked.day}`,
      d2.tokens.accessToken,
    );
    expect(res.statusCode).toBe(200);
    const day = ScheduleResponseSchema.parse(res.json());
    expect(day.doctor.id).toBe(1103);
    const item = day.items.find((i) => i.id === booked.id);
    expect(item).toMatchObject({
      timeFrom: booked.timeFrom,
      durationMin: 30,
      fromApp: true,
      status: "waiting",
      patient: { name: "Серикова Динара Ержановна", sex: "female" },
      services: [{ name: "Консультация кардиолога" }],
    });
    expect(item!.patient.age).toBeGreaterThan(30);
    expect(day.items.every((i) => i.place.clinicId === "alpha")).toBe(true);
    const starts = day.items.map((i) => i.timeFrom);
    expect([...starts].sort()).toEqual(starts);
  });

  it("opens the patient card (IIN masked) and the history inside this clinic", async () => {
    const appt = DoctorAppointmentResponseSchema.parse(
      (
        await h.get(`/v1/doctor/clinics/alpha/appointments/${booked.id}`, d2.tokens.accessToken)
      ).json(),
    ).appointment;
    expect(appt.actions.protocol).toBe("edit");

    const res = await h.get(
      `/v1/doctor/clinics/alpha/patients/${appt.patient.id}/history`,
      d2.tokens.accessToken,
    );
    expect(res.statusCode).toBe(200);
    const history = PatientHistoryResponseSchema.parse(res.json());
    expect(history.patient.iinMasked).toMatch(/^•+0101$/);
    expect(JSON.stringify(history)).not.toContain("000000000101");
    expect(history.patient.phone).toBe("+7 700 000 00 01");
    expect(history.visits.length).toBeGreaterThan(0);
    expect(history.visits[0]!.groups.length).toBeGreaterThan(0);
    expect(history.appointments.map((a) => a.id)).toContain(booked.id);
    // inside this clinic only: nothing from «Бета»
    expect(history.appointments.every((a) => a.place.clinicId === "alpha")).toBe(true);
  });

  it("fills a template, keeps «required», saves — and the patient sees it", async () => {
    const t = d2.tokens.accessToken;
    const templates = TemplatesResponseSchema.parse(
      (await h.get("/v1/doctor/clinics/alpha/protocol-templates", t)).json(),
    );
    expect(templates.mode).toBe("demo");
    const consult = templates.templates.find((x) => x.name === "Консультативный приём")!;
    const template = TemplateResponseSchema.parse(
      (await h.get(`/v1/doctor/clinics/alpha/protocol-templates/${consult.id}`, t)).json(),
    ).template;
    const required = template.sections.flatMap((s) => s.fields).filter((f) => f.required);
    expect(required.length).toBeGreaterThan(0);

    const url = `/v1/doctor/clinics/alpha/appointments/${booked.id}/protocol`;
    expect(ProtocolResponseSchema.parse((await h.get(url, t)).json()).protocol).toBeNull();

    // A draft may be incomplete
    const draft = await send("PUT", url, t, {
      templateId: template.id,
      status: "draft",
      values: { complaints: "Демо: жалоб нет" },
    });
    expect(draft.statusCode).toBe(200);
    expect(draft.json().protocol.status).toBe("draft");

    // Final without required fields → field-level errors
    const incomplete = await send("PUT", url, t, {
      templateId: template.id,
      status: "final",
      values: { complaints: "Демо: жалоб нет" },
    });
    expect(incomplete.statusCode).toBe(400);
    const error = ApiErrorSchema.parse(incomplete.json()).error;
    expect(error.code).toBe("VALIDATION");
    expect(Object.keys(error.fields ?? {}).length).toBeGreaterThan(0);

    // Unknown fields never reach the MIS
    const unknown = await send("PUT", url, t, {
      templateId: template.id,
      status: "draft",
      values: { hacked: "x" },
    });
    expect(unknown.statusCode).toBe(400);

    // Fill every required field with a valid value
    const values: Record<string, unknown> = {};
    for (const f of template.sections.flatMap((s) => s.fields)) {
      if (!f.required) continue;
      if (f.type === "select") values[f.id] = f.options![0];
      else if (f.type === "multiselect") values[f.id] = [f.options![0]];
      else if (f.type === "number") values[f.id] = 1;
      else if (f.type === "date") values[f.id] = booked.day;
      else if (f.type === "checkbox") values[f.id] = true;
      else values[f.id] = `Демо: ${f.label}`;
    }
    const final = await send("PUT", url, t, { templateId: template.id, status: "final", values });
    expect(final.statusCode).toBe(200);
    expect(ProtocolResponseSchema.parse(final.json()).protocol).toMatchObject({
      status: "final",
      mode: "demo",
    });

    // The patient's medical record now has this visit with the protocol groups
    const visits = VisitsResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/visits", p1.tokens.accessToken)).json(),
    ).visits;
    // newest first: the protocol just saved by D2
    const fresh = visits[0];
    expect(fresh?.doctor.id).toBe(1103);
    const visit = VisitResponseSchema.parse(
      (await h.get(`/v1/patient/clinics/alpha/visits/${fresh!.id}`, p1.tokens.accessToken)).json(),
    ).visit;
    expect(visit.groups.map((g) => g.title)).toContain(template.sections[0]!.title);
  });
});

describe("visit status (ТЗ 5.6)", () => {
  it("is allowed on the day of the visit only", async () => {
    const early = await send(
      "PUT",
      `/v1/doctor/clinics/alpha/appointments/${booked.id}/status`,
      d2.tokens.accessToken,
      { status: "came" },
    );
    // booked for a later day → too early
    expect(early.statusCode).toBe(409);
  });

  it("marks «пришёл» on the visit day (clock moved to that day)", async () => {
    let clock = Date.now();
    const later = await createHarness({ now: () => clock });
    try {
      const auth = { authorization: TEST_TOKENS.alpha };
      const q = "/api/bookingavailability?branch_id=101&service_ids=1203&staff_id=1103";
      const first = (await later.mock.inject({ url: q, headers: auth })).json().Data;
      const day: string = first.available_dates[1] ?? first.date;
      const slots = (await later.mock.inject({ url: `${q}&datetime=${day}`, headers: auth })).json()
        .Data.slots as { from: number }[];
      const created = await later.mock.inject({
        method: "POST",
        url: "/api/appointments",
        headers: auth,
        payload: {
          branch_id: 101,
          master_id: 1103,
          service_ids: "1203",
          day,
          time_from: secondsToHHMM(slots[0]!.from),
          country_id: 1,
          source: 1,
          cl_id: 1501,
        },
      });
      const id = created.json().Data.id as number;

      clock = myDocDayTimeToDate(day, "20:00").getTime();
      const doctor = await later.login("doctor", PHONES.d2);
      const res = await later.app.inject({
        method: "PUT",
        url: `/v1/doctor/clinics/alpha/appointments/${id}/status`,
        headers: { authorization: `Bearer ${doctor.tokens.accessToken}` },
        payload: { status: "came" },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().appointment.status).toBe("came");
      // the change is in the MIS journal
      const journal = await later.mock.inject({ url: `/api/journal?id=${id}`, headers: auth });
      expect(journal.json().Data[0].status).toBe(2);
    } finally {
      await later.close();
    }
  });
});

describe("isolation of doctors and clinics (ТЗ 3.2, 3.3, 11.3)", () => {
  it("a doctor sees only clinics of his access", async () => {
    const date = booked.day;
    expect(
      (await h.get(`/v1/doctor/clinics/beta/schedule?date=${date}`, d1.tokens.accessToken))
        .statusCode,
    ).toBe(403);
    expect(
      (await h.get(`/v1/doctor/clinics/alpha/schedule?date=${date}`, d3.tokens.accessToken))
        .statusCode,
    ).toBe(403);
    expect(
      (await h.get(`/v1/doctor/clinics/beta/schedule?date=${date}`, d3.tokens.accessToken))
        .statusCode,
    ).toBe(200);
  });

  it("another doctor of the same clinic cannot open the visit, patient or protocol", async () => {
    const t = d1.tokens.accessToken;
    expect((await h.get(`/v1/doctor/clinics/alpha/appointments/${booked.id}`, t)).statusCode).toBe(
      404,
    );
    expect(
      (await h.get(`/v1/doctor/clinics/alpha/appointments/${booked.id}/protocol`, t)).statusCode,
    ).toBe(404);
    const save = await send(
      "PUT",
      `/v1/doctor/clinics/alpha/appointments/${booked.id}/protocol`,
      t,
      {
        templateId: 1,
        status: "draft",
        values: {},
      },
    );
    expect(save.statusCode).toBe(404);
    // D1's own schedule does not contain D2's visit
    const day = ScheduleResponseSchema.parse(
      (await h.get(`/v1/doctor/clinics/alpha/schedule?date=${booked.day}`, t)).json(),
    );
    expect(day.items.map((i) => i.id)).not.toContain(booked.id);
  });

  it("a doctor cannot open a patient who never visited him", async () => {
    // Петров (1502) has visits with Ахметова (D1), not with Нурланов (D2) in the seeds
    const res = await h.get(
      "/v1/doctor/clinics/alpha/patients/1502/history",
      d2.tokens.accessToken,
    );
    expect(res.statusCode).toBe(404);
  });

  it("the same doctor in two clinics sees two different schedules", async () => {
    const alpha = await h.get(
      `/v1/doctor/clinics/alpha/schedule?date=${booked.day}`,
      d2.tokens.accessToken,
    );
    const beta = await h.get(
      `/v1/doctor/clinics/beta/schedule?date=${booked.day}`,
      d2.tokens.accessToken,
    );
    const a = ScheduleResponseSchema.parse(alpha.json());
    const b = ScheduleResponseSchema.parse(beta.json());
    expect(a.doctor.id).toBe(1103);
    expect(b.doctor.id).toBe(2103);
    expect(b.items.every((i) => i.place.clinicId === "beta")).toBe(true);
    expect(b.items.map((i) => i.id)).not.toContain(booked.id);
  });

  it("patient sessions cannot use doctor routes and vice versa", async () => {
    expect(
      (await h.get(`/v1/doctor/clinics/alpha/schedule?date=${booked.day}`, p1.tokens.accessToken))
        .statusCode,
    ).toBe(403);
    expect((await h.get("/v1/patient/appointments", d2.tokens.accessToken)).statusCode).toBe(403);
  });
});

describe("drafts stay with the doctor (ТЗ 6)", () => {
  it("the patient does not see a draft protocol", async () => {
    const visit = await bookWithD2(h, p1.tokens.accessToken);
    const before = VisitsResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/visits", p1.tokens.accessToken)).json(),
    ).visits.length;
    const res = await send(
      "PUT",
      `/v1/doctor/clinics/alpha/appointments/${visit.id}/protocol`,
      d2.tokens.accessToken,
      { templateId: 1, status: "draft", values: { complaints: "Демо: черновик" } },
    );
    expect(res.statusCode).toBe(200);
    const after = VisitsResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/visits", p1.tokens.accessToken)).json(),
    ).visits.length;
    expect(after).toBe(before);
  });
});
