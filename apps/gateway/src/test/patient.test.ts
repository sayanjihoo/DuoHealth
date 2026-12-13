import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  AppointmentResponseSchema,
  AppointmentsResponseSchema,
  AvailabilityResponseSchema,
  BonusesResponseSchema,
  PatientFilesResponseSchema,
  PatientProfileResponseSchema,
  BookingDoctorsResponseSchema,
  BookingServicesResponseSchema,
  PaymentsResponseSchema,
  VisitResponseSchema,
  VisitsResponseSchema,
  myDocDayTimeToDate,
  normalizeMyDocTime,
  todayInMyDoc,
  type AuthResponse,
} from "@mydoc/shared";
import { createHarness, PHONES } from "./harness";

type Harness = Awaited<ReturnType<typeof createHarness>>;

let h: Harness;
let p1: AuthResponse;
let p2: AuthResponse;
let keySeq = 0;
const newKey = () => `test-key-${Date.now()}-${(keySeq += 1)}`;

it("returns a timeline without reading the service directory until appointment details are opened", async () => {
  const upstream: string[] = [];
  const env = await createHarness({
    wrapFetch: (fetch) => (input, init) => {
      upstream.push(new URL(String(input)).pathname);
      return fetch(input, init);
    },
  });
  try {
    const { tokens } = await env.login("patient", PHONES.p1);
    upstream.length = 0;
    const timeline = () =>
      env.get("/v1/patient/appointments?scope=upcoming&view=timeline", tokens.accessToken);
    const result = await timeline();
    expect(result.statusCode).toBe(200);
    const { appointments } = AppointmentsResponseSchema.parse(result.json());
    const appointment = appointments.find((item) => item.services.length > 0)!;
    expect(appointment.serviceNamesDeferred).toBe(true);
    expect(upstream.filter((path) => path.endsWith("/journal"))).toHaveLength(2);
    expect(upstream.some((path) => path.endsWith("/services"))).toBe(false);
    const details = await env.get(
      `/v1/patient/clinics/${appointment.place.clinicId}/appointments/${appointment.id}`,
      tokens.accessToken,
    );
    expect(details.statusCode).toBe(200);
    const loaded = AppointmentResponseSchema.parse(details.json()).appointment;
    expect(loaded).toMatchObject({
      id: appointment.id,
      day: appointment.day,
      status: appointment.status,
      totalCost: appointment.totalCost,
    });
    expect(loaded.services[0]?.name).not.toMatch(/^Услуга №/);
    expect(upstream.some((path) => path.endsWith("/services"))).toBe(true);
    const refreshed = AppointmentsResponseSchema.parse((await timeline()).json());
    expect(
      refreshed.appointments.find(
        (item) => item.id === appointment.id && item.place.clinicId === appointment.place.clinicId,
      )?.serviceNamesDeferred,
    ).toBeUndefined();
  } finally {
    await env.close();
  }
});

beforeAll(async () => {
  h = await createHarness();
  p1 = await h.login("patient", PHONES.p1);
  p2 = await h.login("patient", PHONES.p2);
});
afterAll(async () => {
  await h.close();
});

const send = (
  method: "POST" | "PATCH" | "DELETE",
  url: string,
  token: string,
  payload?: object,
  headers: Record<string, string> = {},
) =>
  h.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}`, ...headers },
    ...(payload ? { payload } : {}),
  });

/** Walks the wizard: services → doctors → first free time. */
async function pickSlot(
  token: string,
  clinicId: string,
  branchId: number,
  serviceName: string,
  offset = 0,
) {
  const services = BookingServicesResponseSchema.parse(
    (await h.get(`/v1/patient/clinics/${clinicId}/services?branchId=${branchId}`, token)).json(),
  );
  const service = services.services.find((s) => s.name === serviceName)!;
  expect(service).toBeDefined();
  const doctors = BookingDoctorsResponseSchema.parse(
    (
      await h.get(
        `/v1/patient/clinics/${clinicId}/doctors?branchId=${branchId}&serviceIds=${service.id}`,
        token,
      )
    ).json(),
  );
  const doctor = doctors.doctors[0]!;
  const first = AvailabilityResponseSchema.parse(
    (
      await h.get(
        `/v1/patient/clinics/${clinicId}/availability?branchId=${branchId}&serviceIds=${service.id}&doctorId=${doctor.id}`,
        token,
      )
    ).json(),
  );
  // a day after the first one, so "today" edge cases never make the test flaky
  const day = first.availableDates[1] ?? first.date;
  const avail = AvailabilityResponseSchema.parse(
    (
      await h.get(
        `/v1/patient/clinics/${clinicId}/availability?branchId=${branchId}&serviceIds=${service.id}&doctorId=${doctor.id}&date=${day}`,
        token,
      )
    ).json(),
  );
  expect(avail.times.length).toBeGreaterThan(offset);
  return { service, doctor, day: avail.date, time: avail.times[offset]!.time, avail };
}

describe("scenario 11.1 — patient books and sees the visit (ТЗ 4.2, 4.3)", () => {
  it("books through the wizard, the visit is in MyDoc and in «upcoming»", async () => {
    const token = p1.tokens.accessToken;
    const slot = await pickSlot(token, "alpha", 101, "Консультация терапевта");
    expect(slot.avail.durationMin).toBe(20);
    expect(slot.avail.times.every((t) => /^\d{2}:\d{2}$/.test(t.time))).toBe(true);

    const res = await send(
      "POST",
      "/v1/patient/clinics/alpha/appointments",
      token,
      {
        branchId: 101,
        serviceIds: [slot.service.id],
        doctorId: slot.doctor.id,
        day: slot.day,
        time: slot.time,
      },
      { "idempotency-key": newKey() },
    );
    expect(res.statusCode).toBe(201);
    const { appointment } = AppointmentResponseSchema.parse(res.json());
    expect(appointment).toMatchObject({
      day: slot.day,
      timeFrom: slot.time,
      status: "waiting",
      canCancel: true,
      place: { clinicId: "alpha", branchName: "Центр", source: "mock" },
      doctor: { id: slot.doctor.id },
    });
    expect(appointment.place.branchAddress).toContain("демо-адрес");
    expect(appointment.services[0]!.name).toBe("Консультация терапевта");

    const upcoming = AppointmentsResponseSchema.parse(
      (await h.get("/v1/patient/appointments?scope=upcoming", token)).json(),
    );
    expect(upcoming.appointments.map((a) => a.id)).toContain(appointment.id);
    // Both clinics of P1 are in the list, sorted by time
    expect(new Set(upcoming.appointments.map((a) => a.place.clinicId))).toEqual(
      new Set(["alpha", "beta"]),
    );
    const starts = upcoming.appointments.map((a) => `${a.day} ${a.timeFrom}`);
    expect([...starts].sort()).toEqual(starts);

    // The visit really reached the MIS: it is in the mock's /journal
    const journal = await h.mock.inject({
      url: `/api/journal?id=${appointment.id}`,
      headers: { authorization: "test-token-alpha" },
    });
    expect(journal.json().Data[0]).toMatchObject({ id: appointment.id, rec_status: 1 });

    // The taken time is no longer offered
    const after = AvailabilityResponseSchema.parse(
      (
        await h.get(
          `/v1/patient/clinics/alpha/availability?branchId=101&serviceIds=${slot.service.id}&doctorId=${slot.doctor.id}&date=${slot.day}`,
          token,
        )
      ).json(),
    );
    expect(after.times.map((t) => t.time)).not.toContain(slot.time);
  });

  it("shows past visits and opens a protocol of an existing card (ТЗ 4.4, 4.5)", async () => {
    const token = p1.tokens.accessToken;
    const past = AppointmentsResponseSchema.parse(
      (await h.get("/v1/patient/appointments?scope=past&clinicId=alpha", token)).json(),
    );
    expect(past.appointments.length).toBeGreaterThan(0);
    expect(past.appointments.every((a) => a.place.clinicId === "alpha")).toBe(true);
    expect(past.appointments.every((a) => !a.canCancel)).toBe(true);

    const visits = VisitsResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/visits", token)).json(),
    );
    expect(visits.visits.length).toBeGreaterThan(0);
    const visit = VisitResponseSchema.parse(
      (await h.get(`/v1/patient/clinics/alpha/visits/${visits.visits[0]!.id}`, token)).json(),
    ).visit;
    expect(visit.groups.length).toBeGreaterThan(0);
    expect(visit.groups.map((g) => g.title)).toContain("Заключение");
    expect(visit.doctor.name).not.toMatch(/^Врач №/);
  });

  it("lists and opens only protocols with status 1", async () => {
    const token = p1.tokens.accessToken;
    const endpoint = "/v1/patient/clinics/alpha/visits";
    const existing = VisitsResponseSchema.parse((await h.get(endpoint, token)).json()).visits[0]!;
    const subscriber = h.mock.store.subscribers.find((sub) => sub.key === "alpha")!;
    const protocol = subscriber.seeing.find((row) => row.id === existing.id)!;
    const cases = [0, 2, "1", "unknown"].map((status, index) => ({
      ...protocol,
      id: 9900 + index,
      status,
    }));
    subscriber.seeing.push(...cases);
    try {
      const visits = VisitsResponseSchema.parse((await h.get(endpoint, token)).json()).visits;
      const added = visits.filter((visit) => cases.some((row) => row.id === visit.id));
      expect(added.map((visit) => visit.id)).toEqual([9902]);

      for (const { id, status } of cases) {
        const result = await h.get(`${endpoint}/${id}`, token);
        expect(result.statusCode).toBe(status === "1" ? 200 : 404);
      }
    } finally {
      subscriber.seeing.splice(-cases.length);
    }
  });

  it("shows payments and receipts separately per clinic (ТЗ 4.10)", async () => {
    const token = p1.tokens.accessToken;
    const alpha = PaymentsResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/payments", token)).json(),
    );
    const beta = PaymentsResponseSchema.parse(
      (await h.get("/v1/patient/clinics/beta/payments", token)).json(),
    );
    expect(alpha.receipts.length).toBeGreaterThan(0);
    expect(beta.receipts.length).toBeGreaterThan(0);
    expect(alpha.receipts.every((r) => r.place.clinicId === "alpha")).toBe(true);
    expect(beta.receipts.every((r) => r.place.clinicId === "beta")).toBe(true);
    expect(alpha.onlinePayment).toBe("unavailable");
    expect(JSON.stringify(alpha)).not.toContain("sal_value");
  });
});

describe("no duplicates (ТЗ 9.2)", () => {
  it("returns the same appointment for a repeated Idempotency-Key", async () => {
    const token = p1.tokens.accessToken;
    const slot = await pickSlot(token, "alpha", 101, "ЭКГ");
    const key = newKey();
    const body = {
      branchId: 101,
      serviceIds: [slot.service.id],
      doctorId: slot.doctor.id,
      day: slot.day,
      time: slot.time,
    };
    const first = await send("POST", "/v1/patient/clinics/alpha/appointments", token, body, {
      "idempotency-key": key,
    });
    const second = await send("POST", "/v1/patient/clinics/alpha/appointments", token, body, {
      "idempotency-key": key,
    });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    expect(second.json().appointment.id).toBe(first.json().appointment.id);

    const other = await send(
      "POST",
      "/v1/patient/clinics/alpha/appointments",
      token,
      { ...body, time: "23:45" },
      { "idempotency-key": key },
    );
    expect(other.statusCode).toBe(409);
    expect(ApiErrorSchema.parse(other.json()).error.code).toBe("CONFLICT");
  });

  it("requires an Idempotency-Key", async () => {
    const res = await send(
      "POST",
      "/v1/patient/clinics/alpha/appointments",
      p1.tokens.accessToken,
      {
        branchId: 101,
        serviceIds: [1201],
        doctorId: 1101,
        day: "2030-01-01",
        time: "10:00",
      },
    );
    expect(res.statusCode).toBe(400);
  });

  it("maps «time taken» to SLOT_TAKEN with a human message", async () => {
    const token = p1.tokens.accessToken;
    const slot = await pickSlot(token, "alpha", 101, "Консультация кардиолога");
    const body = {
      branchId: 101,
      serviceIds: [slot.service.id],
      doctorId: slot.doctor.id,
      day: slot.day,
      time: slot.time,
    };
    const ok = await send("POST", "/v1/patient/clinics/alpha/appointments", token, body, {
      "idempotency-key": newKey(),
    });
    expect(ok.statusCode).toBe(201);
    const again = await send(
      "POST",
      "/v1/patient/clinics/alpha/appointments",
      p2.tokens.accessToken,
      body,
      { "idempotency-key": newKey() },
    );
    expect(again.statusCode).toBe(409);
    const error = ApiErrorSchema.parse(again.json()).error;
    expect(["SLOT_TAKEN", "NO_WINDOW"]).toContain(error.code);
    expect(error.message).toMatch(/Выберите другое/);
  });
});

describe("no blind retry of POST /appointments (ТЗ 9.2)", () => {
  it("finds the visit in /journal when the answer to POST was lost", async () => {
    let dropNextBookingAnswer = true;
    const lossy = await createHarness({
      wrapFetch: (f) => async (input, init) => {
        const res = await f(input, init);
        const url = String(input);
        if (init?.method === "POST" && url.endsWith("/appointments") && dropNextBookingAnswer) {
          dropNextBookingAnswer = false;
          const error = new Error("The operation timed out");
          error.name = "TimeoutError";
          throw error;
        }
        return res;
      },
    });
    try {
      const auth = await lossy.login("patient", PHONES.p2);
      const token = auth.tokens.accessToken;
      const services = (
        await lossy.get("/v1/patient/clinics/alpha/services?branchId=101", token)
      ).json() as { services: { id: number; name: string }[] };
      const service = services.services.find((s) => s.name === "Консультация терапевта")!;
      const avail = (
        await lossy.get(
          `/v1/patient/clinics/alpha/availability?branchId=101&serviceIds=${service.id}&doctorId=1101`,
          token,
        )
      ).json() as { availableDates: string[] };
      const day = avail.availableDates[2]!;
      const times = (
        await lossy.get(
          `/v1/patient/clinics/alpha/availability?branchId=101&serviceIds=${service.id}&doctorId=1101&date=${day}`,
          token,
        )
      ).json() as { times: { time: string }[] };
      const time = times.times[0]!.time;

      const res = await lossy.app.inject({
        method: "POST",
        url: "/v1/patient/clinics/alpha/appointments",
        headers: { authorization: `Bearer ${token}`, "idempotency-key": newKey() },
        payload: { branchId: 101, serviceIds: [service.id], doctorId: 1101, day, time },
      });
      expect(res.statusCode).toBe(201);
      expect(res.json().appointment).toMatchObject({ day, timeFrom: time });

      const journal = await lossy.mock.inject({
        url: `/api/journal?patient_id=1502&day=${day}`,
        headers: { authorization: "test-token-alpha" },
      });
      const rows = journal.json().Data as {
        master_id: number;
        rec_status: number;
        timefrom: number;
      }[];
      const sameSlot = rows.filter(
        (r) =>
          r.master_id === 1101 && r.rec_status === 1 && normalizeMyDocTime(r.timefrom) === time,
      );
      expect(sameSlot).toHaveLength(1);
    } finally {
      await lossy.close();
    }
  });
});

describe("reschedule and cancel (ТЗ 4.3)", () => {
  it("moves and then cancels the patient's own appointment", async () => {
    const token = p1.tokens.accessToken;
    const slot = await pickSlot(token, "alpha", 101, "УЗИ органов брюшной полости");
    const created = AppointmentResponseSchema.parse(
      (
        await send(
          "POST",
          "/v1/patient/clinics/alpha/appointments",
          token,
          {
            branchId: 101,
            serviceIds: [slot.service.id],
            doctorId: slot.doctor.id,
            day: slot.day,
            time: slot.time,
          },
          { "idempotency-key": newKey() },
        )
      ).json(),
    ).appointment;

    const later = slot.avail.times.at(-1)!.time;
    const moved = await send(
      "PATCH",
      `/v1/patient/clinics/alpha/appointments/${created.id}`,
      token,
      { day: slot.day, time: later },
    );
    expect(moved.statusCode).toBe(200);
    expect(moved.json().appointment).toMatchObject({ id: created.id, timeFrom: later });

    const cancelled = await send(
      "DELETE",
      `/v1/patient/clinics/alpha/appointments/${created.id}?reason=${encodeURIComponent("Не смогу прийти")}`,
      token,
    );
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().appointment.status).toBe("cancelled");

    // Repeating the cancel is safe
    const again = await send(
      "DELETE",
      `/v1/patient/clinics/alpha/appointments/${created.id}`,
      token,
    );
    expect(again.statusCode).toBe(200);

    const upcoming = AppointmentsResponseSchema.parse(
      (await h.get("/v1/patient/appointments?scope=upcoming", token)).json(),
    );
    expect(upcoming.appointments.map((a) => a.id)).not.toContain(created.id);
    const past = AppointmentsResponseSchema.parse(
      (await h.get("/v1/patient/appointments?scope=past", token)).json(),
    );
    expect(past.appointments.find((a) => a.id === created.id)?.status).toBe("cancelled");

    const moveCancelled = await send(
      "PATCH",
      `/v1/patient/clinics/alpha/appointments/${created.id}`,
      token,
      { day: slot.day, time: slot.time },
    );
    expect(ApiErrorSchema.parse(moveCancelled.json()).error.code).toBe("APPOINTMENT_CANCELLED");
  });
});

describe("isolation (ТЗ 3.3, 10)", () => {
  it("P2 cannot see, move or cancel P1's appointment", async () => {
    const upcoming = AppointmentsResponseSchema.parse(
      (await h.get("/v1/patient/appointments?scope=upcoming", p1.tokens.accessToken)).json(),
    );
    const target = upcoming.appointments.find((a) => a.place.clinicId === "alpha")!;
    const t2 = p2.tokens.accessToken;
    const move = await send("PATCH", `/v1/patient/clinics/alpha/appointments/${target.id}`, t2, {
      day: target.day,
      time: target.timeFrom,
    });
    expect(move.statusCode).toBe(404);
    const cancel = await send("DELETE", `/v1/patient/clinics/alpha/appointments/${target.id}`, t2);
    expect(cancel.statusCode).toBe(404);

    const mine = AppointmentsResponseSchema.parse(
      (await h.get("/v1/patient/appointments?scope=upcoming", t2)).json(),
    );
    expect(mine.appointments.map((a) => a.id)).not.toContain(target.id);
  });

  it("P2 cannot open P1's protocol and has no access to a clinic without a card", async () => {
    const visits = VisitsResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/visits", p1.tokens.accessToken)).json(),
    );
    const foreign = visits.visits[0]!.id;
    const t2 = p2.tokens.accessToken;
    expect((await h.get(`/v1/patient/clinics/alpha/visits/${foreign}`, t2)).statusCode).toBe(404);
    for (const url of [
      "/v1/patient/clinics/beta/visits",
      "/v1/patient/clinics/beta/payments",
      "/v1/patient/appointments?clinicId=beta",
    ]) {
      expect((await h.get(url, t2)).statusCode).toBe(403);
    }
  });

  it("a doctor session cannot use patient routes", async () => {
    const doctor = await h.login("doctor", PHONES.d1);
    const res = await h.get("/v1/patient/appointments", doctor.tokens.accessToken);
    expect(res.statusCode).toBe(403);
  });

  it("switching the clinic changes services and prices", async () => {
    const token = p1.tokens.accessToken;
    const alpha = BookingServicesResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/services?branchId=101", token)).json(),
    );
    const beta = BookingServicesResponseSchema.parse(
      (await h.get("/v1/patient/clinics/beta/services?branchId=201", token)).json(),
    );
    const names = (r: typeof alpha) => r.services.map((s) => s.name);
    expect(names(alpha)).toContain("УЗИ органов брюшной полости");
    expect(names(beta)).toContain("Консультация педиатра");
    expect(names(alpha)).not.toContain("Консультация педиатра");
  });
});

describe("first free day (wizard opens on a day with times)", () => {
  it("skips today when every start is already too close to now", async () => {
    // Gateway clock: 13:50 today — MyDoc still has today's windows until 14:00 for Нурланов.
    const lateNow = myDocDayTimeToDate(todayInMyDoc(), "13:50").getTime();
    const late = await createHarness({ now: () => lateNow });
    try {
      const auth = await late.login("patient", PHONES.p1);
      const res = await late.get(
        "/v1/patient/clinics/alpha/availability?branchId=101&serviceIds=1203&doctorId=1103",
        auth.tokens.accessToken,
      );
      const body = AvailabilityResponseSchema.parse(res.json());
      if (body.availableDates.length) {
        expect(body.times.length).toBeGreaterThan(0);
        expect(body.availableDates).not.toContain(todayInMyDoc());
        expect(body.date).not.toBe(todayInMyDoc());
        // asking for that day explicitly (what the app does next) must not bring today back
        const explicit = AvailabilityResponseSchema.parse(
          (
            await late.get(
              `/v1/patient/clinics/alpha/availability?branchId=101&serviceIds=1203&doctorId=1103&date=${body.date}`,
              auth.tokens.accessToken,
            )
          ).json(),
        );
        expect(explicit.availableDates).not.toContain(todayInMyDoc());
      }
    } finally {
      await late.close();
    }
  });
});

describe("documents, lab results, media and bonuses (ТЗ 4.6–4.9, 6)", () => {
  it("come per clinic, tied to visits, as links to the MIS (demo)", async () => {
    const token = p1.tokens.accessToken;
    const res = await h.get("/v1/patient/clinics/alpha/files", token);
    expect(res.statusCode).toBe(200);
    const files = PatientFilesResponseSchema.parse(res.json());
    expect(files.mode).toBe("demo");
    expect(files.documents.length).toBeGreaterThan(0);
    expect(files.media.length).toBeGreaterThan(0); // Серикова had an ultrasound in «Альфа»
    expect(files.documents.every((d) => d.place.clinicId === "alpha" && d.appointmentId)).toBe(
      true,
    );
    expect(files.documents.every((d) => d.url?.startsWith("http"))).toBe(true);

    const beta = PatientFilesResponseSchema.parse(
      (await h.get("/v1/patient/clinics/beta/files", token)).json(),
    );
    expect(beta.labResults.length).toBeGreaterThan(0); // blood test in «Бета»
    expect(beta.labResults[0]!.place.clinicId).toBe("beta");
    expect(beta.labResults[0]!.appointmentId).not.toBeNull();
    expect(beta.labResults[0]!.items[0]).toMatchObject({ name: "Гемоглобин", value: "112" });

    const file = await h.mock.inject({ url: new URL(files.documents[0]!.url!).pathname });
    expect(file.statusCode).toBe(200);
    expect(file.body).toContain("ДЕМО");

    const bonuses = BonusesResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/bonuses", token)).json(),
    );
    expect(bonuses).toMatchObject({ mode: "demo", clinicId: "alpha" });
    expect(bonuses.balance).toBeGreaterThan(0);
  });

  it("exposes a standalone teaching lab in the home branch of each Alpha demo patient", async () => {
    const nurlanov = await h.login("patient", PHONES.d2);
    const ids = new Set<number>();
    for (const auth of [p1, p2, nurlanov]) {
      const res = await h.get("/v1/patient/clinics/alpha/files", auth.tokens.accessToken);
      expect(res.statusCode).toBe(200);
      const { labResults } = PatientFilesResponseSchema.parse(res.json());
      expect(labResults).toHaveLength(1);
      const [lab] = labResults;
      expect(lab).toMatchObject({
        title: "Общий анализ крови (демо)",
        status: "ready",
        appointmentId: null,
        place: { clinicId: "alpha", branchId: 101 },
        items: [
          { name: "Гемоглобин", value: "112", unit: "г/л", reference: "120–150" },
          { name: "Лейкоциты", value: "6,4", unit: "10⁹/л", reference: "4–9" },
        ],
      });
      const sheet = await h.mock.inject({ url: new URL(lab!.url!).pathname });
      expect(sheet.statusCode).toBe(200);
      expect(sheet.body).toContain("ДЕМО · Учебный бланк");
      expect(sheet.body).toContain("112 г/л");
      ids.add(lab!.id);
    }
    expect(ids.size).toBe(3);
  });

  it("are closed to other patients and clinics without a card", async () => {
    const t2 = p2.tokens.accessToken;
    expect((await h.get("/v1/patient/clinics/beta/files", t2)).statusCode).toBe(403);
    expect((await h.get("/v1/patient/clinics/beta/bonuses", t2)).statusCode).toBe(403);
    const mine = PatientFilesResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/files", t2)).json(),
    );
    const theirs = PatientFilesResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/files", p1.tokens.accessToken)).json(),
    );
    const ids = new Set(theirs.documents.map((d) => d.id));
    expect(mine.documents.some((d) => ids.has(d.id))).toBe(false);
  });
});

describe("profile (ТЗ 4.1)", () => {
  it("shows the card of every clinic, IIN masked, read only", async () => {
    const res = await h.get("/v1/patient/profile", p1.tokens.accessToken);
    expect(res.statusCode).toBe(200);
    const body = PatientProfileResponseSchema.parse(res.json());
    expect(body.cards.map((c) => c.clinicId).sort()).toEqual(["alpha", "beta"]);
    expect(body.cards[0]).toMatchObject({ fullName: "Серикова Динара Ержановна", sex: "female" });
    expect(body.editable).toBe(false);
    expect(JSON.stringify(body)).not.toContain("000000000101");
  });
});
