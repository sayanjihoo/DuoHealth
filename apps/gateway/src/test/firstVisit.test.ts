import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AppointmentResponseSchema,
  AppointmentsResponseSchema,
  AvailabilityResponseSchema,
  BookingDoctorsResponseSchema,
  BookingServicesResponseSchema,
  ClinicsResponseSchema,
  FirstAppointmentResponseSchema,
  type AuthResponse,
} from "@mydoc/shared";
import { createHarness, PHONES, TEST_TOKENS } from "./harness";

/** A synthetic IIN that no demo card has (starts with 0000 — cannot exist). */
const NEW_IIN = "000000000777";
/** A beta filler card: its phone is 77000009110, not the phone of any demo account. */
const FILLER_IIN = "000000000910";

let h: Awaited<ReturnType<typeof createHarness>>;
let p2: AuthResponse;
let seq = 0;
const key = () => `first-visit-${Date.now()}-${(seq += 1)}`;

beforeAll(async () => {
  h = await createHarness();
  p2 = await h.login("patient", PHONES.p2);
});
afterAll(async () => {
  await h.close();
});

const patient = (over: Record<string, unknown> = {}) => ({
  fullName: "петров алексей викторович",
  birthDate: "1988-09-03",
  sex: "male",
  phone: "+7 700 000 00 02",
  resident: true,
  iin: NEW_IIN,
  consent: true,
  ...over,
});

/** services → doctors → a free time in beta, through the public or the patient catalog. */
async function slotInBeta(
  base: string,
  token: string | null,
  offset = 0,
  app = h.app,
  clinicId = "beta",
) {
  const get = (url: string) =>
    app.inject({
      method: "GET",
      url: `${base}${url}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  const services = BookingServicesResponseSchema.parse(
    (await get(`/clinics/${clinicId}/services?branchId=201`)).json(),
  );
  const service = services.services.find((s) => s.name === "Консультация невролога")!;
  const doctors = BookingDoctorsResponseSchema.parse(
    (await get(`/clinics/${clinicId}/doctors?branchId=201&serviceIds=${service.id}`)).json(),
  );
  const doctor = doctors.doctors[0]!;
  const first = AvailabilityResponseSchema.parse(
    (
      await get(
        `/clinics/${clinicId}/availability?branchId=201&serviceIds=${service.id}&doctorId=${doctor.id}`,
      )
    ).json(),
  );
  const day = first.availableDates[1] ?? first.date;
  const avail = AvailabilityResponseSchema.parse(
    (
      await get(
        `/clinics/${clinicId}/availability?branchId=201&serviceIds=${service.id}&doctorId=${doctor.id}&date=${day}`,
      )
    ).json(),
  );
  return {
    branchId: 201,
    serviceIds: [service.id],
    doctorId: doctor.id,
    day: avail.date,
    time: avail.times[offset]!.time,
  };
}

const post = (url: string, token: string | null, payload: object, idem = key()) =>
  h.app.inject({
    method: "POST",
    url,
    headers: {
      "idempotency-key": idem,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    payload,
  });

async function betaCard(iin: string) {
  const res = await h.mock.inject({
    method: "GET",
    url: `/api/patients?iin=${iin}`,
    headers: { authorization: TEST_TOKENS.beta },
  });
  return res.json().Data[0] as { id: number; phone: string; fio: string };
}

describe("first visit to a clinic without a card (ТЗ 2.4, scenario B)", () => {
  it("shows the catalog of a clinic where the patient has no card yet", async () => {
    const records = ClinicsResponseSchema.parse(
      (await h.get("/v1/clinics?purpose=records", p2.tokens.accessToken)).json(),
    );
    expect(records.clinics.map((c) => c.id)).toEqual(["alpha"]);
    const slot = await slotInBeta("/v1/patient", p2.tokens.accessToken);
    expect(slot.time).toMatch(/^\d{2}:\d{2}$/);
  });

  it("refuses without consent and with a malformed IIN", async () => {
    const slot = await slotInBeta("/v1/patient", p2.tokens.accessToken);
    const url = "/v1/patient/clinics/beta/first-appointment";
    const token = p2.tokens.accessToken;
    expect(
      (await post(url, token, { ...slot, patient: patient({ consent: false }) })).statusCode,
    ).toBe(400);
    expect(
      (await post(url, token, { ...slot, patient: patient({ iin: "12345" }) })).statusCode,
    ).toBe(400);
    expect(
      (await post(url, token, { ...slot, patient: patient({ resident: false, iin: undefined }) }))
        .statusCode,
    ).toBe(400);
  });

  it("does not link someone else's card and never changes it", async () => {
    const before = await betaCard(FILLER_IIN);
    const slot = await slotInBeta("/v1/patient", p2.tokens.accessToken);
    const res = await post("/v1/patient/clinics/beta/first-appointment", p2.tokens.accessToken, {
      ...slot,
      patient: patient({ iin: FILLER_IIN, fullName: "Другое Имя" }),
    });
    expect(res.statusCode).toBe(201);
    expect(FirstAppointmentResponseSchema.parse(res.json()).linked).toBe(false);
    const after = await betaCard(FILLER_IIN);
    expect(after).toMatchObject({ phone: before.phone, fio: before.fio });
    const records = ClinicsResponseSchema.parse(
      (await h.get("/v1/clinics?purpose=records", p2.tokens.accessToken)).json(),
    );
    expect(records.clinics.map((c) => c.id)).toEqual(["alpha"]);
  });

  it("creates the card, books, links it to the account and keeps the link after login", async () => {
    const token = p2.tokens.accessToken;
    const slot = await slotInBeta("/v1/patient", token, 1);
    const idem = key();
    // No phone in the form: the login phone is used.
    const body = { ...slot, patient: patient({ phone: undefined }) };
    const res = await post("/v1/patient/clinics/beta/first-appointment", token, body, idem);
    expect(res.statusCode).toBe(201);
    const { appointment, linked } = FirstAppointmentResponseSchema.parse(res.json());
    expect(linked).toBe(true);
    expect(appointment).toMatchObject({ day: slot.day, timeFrom: slot.time, status: "waiting" });
    expect(appointment.place.clinicId).toBe("beta");

    const card = await betaCard(NEW_IIN);
    expect(card).toMatchObject({ fio: "Петров Алексей Викторович", phone: "+7 700 000 00 02" });

    const again = await post("/v1/patient/clinics/beta/first-appointment", token, body, idem);
    expect(again.statusCode).toBe(200);
    expect(again.json().appointment.id).toBe(appointment.id);

    const relogin = await h.login("patient", PHONES.p2);
    const t2 = relogin.tokens.accessToken;
    const records = ClinicsResponseSchema.parse(
      (await h.get("/v1/clinics?purpose=records", t2)).json(),
    );
    expect(records.clinics.map((c) => c.id).sort()).toEqual(["alpha", "beta"]);
    const upcoming = AppointmentsResponseSchema.parse(
      (await h.get("/v1/patient/appointments?scope=upcoming", t2)).json(),
    );
    expect(upcoming.appointments.map((a) => a.id)).toContain(appointment.id);

    const second = await post("/v1/patient/clinics/beta/first-appointment", t2, {
      ...(await slotInBeta("/v1/patient", t2, 2)),
      patient: patient(),
    });
    expect(second.statusCode).toBe(409);
  });
});

describe("booking without an account from the first screen", () => {
  it("lists clinics and books with the form only", async () => {
    const clinics = ClinicsResponseSchema.parse(
      (await h.app.inject({ method: "GET", url: "/v1/public/clinics" })).json(),
    );
    expect(clinics.clinics.map((c) => c.id).sort()).toEqual(["alpha", "beta"]);

    const slot = await slotInBeta("/v1/public", null, 3);
    const idem = key();
    const body = {
      ...slot,
      patient: patient({ iin: "000000000778", phone: "87001112233", fullName: "Гостева Мария" }),
    };
    const noPhone = await post("/v1/public/clinics/beta/first-appointment", null, {
      ...body,
      patient: { ...body.patient, phone: undefined },
    });
    expect(noPhone.statusCode).toBe(400);
    const res = await post("/v1/public/clinics/beta/first-appointment", null, body, idem);
    expect(res.statusCode).toBe(201);
    const { appointment } = AppointmentResponseSchema.parse(res.json());
    expect(appointment.timeFrom).toBe(slot.time);
    expect(res.json()).not.toHaveProperty("linked");
    expect((await betaCard("000000000778")).phone).toBe("+7 700 111 22 33");

    const replay = await post("/v1/public/clinics/beta/first-appointment", null, body, idem);
    expect(replay.statusCode).toBe(200);
    const other = await post(
      "/v1/public/clinics/beta/first-appointment",
      null,
      {
        ...body,
        patient: { ...body.patient, iin: "000000000779" },
      },
      idem,
    );
    expect(other.statusCode).toBe(409);
  });

  it("does not open any patient data without a session", async () => {
    for (const url of [
      "/v1/patient/appointments",
      "/v1/clinics",
      "/v1/patient/clinics/beta/services?branchId=201",
    ]) {
      expect((await h.app.inject({ method: "GET", url })).statusCode).toBe(401);
    }
  });
});

describe("first visit when MyDoc's answer is lost (ТЗ 9.2)", () => {
  it("finds the card by IIN and the visit in the journal instead of booking twice", async () => {
    let drop = true;
    const lossy = await createHarness({
      wrapFetch: (f) => async (input, init) => {
        const res = await f(input, init);
        if (init?.method === "POST" && String(input).endsWith("/appointments") && drop) {
          drop = false;
          const error = new Error("The operation timed out");
          error.name = "TimeoutError";
          throw error;
        }
        return res;
      },
    });
    try {
      const slot = await slotInBeta("/v1/public", null, 0, lossy.app);
      const res = await lossy.app.inject({
        method: "POST",
        url: "/v1/public/clinics/beta/first-appointment",
        headers: { "idempotency-key": key() },
        payload: { ...slot, patient: patient({ iin: "000000000780" }) },
      });
      expect(res.statusCode).toBe(201);
      const auth = { authorization: TEST_TOKENS.beta };
      const card = (
        await lossy.mock.inject({
          method: "GET",
          url: "/api/patients?iin=000000000780",
          headers: auth,
        })
      ).json().Data[0] as { id: number };
      const journal = await lossy.mock.inject({
        method: "GET",
        url: `/api/journal?patient_id=${card.id}`,
        headers: auth,
      });
      const visits = journal.json().Data as { id: number }[];
      expect(visits.map((v) => v.id)).toEqual([res.json().appointment.id]);
    } finally {
      await lossy.close();
    }
  });
});

describe("booking source of a live MyDoc subscriber", () => {
  it("blocks a misconfigured clinic before POST and forwards the sole valid source after correction", async () => {
    const forwardedSources: number[] = [];
    const live = await createHarness({
      config: {
        MYDOC_ALLOW_FIRST_BOOKING: "true",
        MYDOC_CLINIC_BETA_LIVE_TOKEN: TEST_TOKENS.beta,
        MYDOC_CLINIC_BETA_LIVE_NAME: "Тестовый подписчик",
        MYDOC_CLINIC_BETA_LIVE_URL: "https://mock.test/api",
      },
      wrapFetch: (fetch) => async (input, init) => {
        if (init?.method === "POST" && String(input).endsWith("/appointments")) {
          const body = JSON.parse(String(init.body)) as { source: number };
          forwardedSources.push(body.source);
        }
        return fetch(input, init);
      },
    });
    try {
      const slot = await slotInBeta("/v1/public", null, 0, live.app, "beta-live");
      const submit = () =>
        live.app.inject({
          method: "POST",
          url: "/v1/public/clinics/beta-live/first-appointment",
          headers: { "idempotency-key": key() },
          payload: { ...slot, patient: patient({ iin: "000000000781" }) },
        });

      const noSource = await submit();
      expect(noSource.statusCode).toBe(409);
      expect(noSource.json().error.code).toBe("SERVICE_UNAVAILABLE");
      expect(forwardedSources).toEqual([]);

      live.mock.store.bySubscriberToken(TEST_TOKENS.beta)!.sources = [
        { id: 17, name: "Запись из приложения" },
      ];
      live.deps.registry.invalidate("beta-live");
      const response = await submit();
      expect(response.statusCode).toBe(201);
      expect(forwardedSources).toEqual([17]);

      const account = await live.login("patient", PHONES.p2);
      const next = await slotInBeta("/v1/public", null, 0, live.app, "beta-live");
      const submitSignedIn = (payload: object, idempotencyKey: string) =>
        live.app.inject({
          method: "POST",
          url: "/v1/patient/clinics/beta-live/first-appointment",
          headers: {
            authorization: `Bearer ${account.tokens.accessToken}`,
            "idempotency-key": idempotencyKey,
          },
          payload,
        });
      const card = patient({ iin: "000000000782" });
      const missingPhone = await submitSignedIn(
        { ...next, patient: { ...card, phone: undefined } },
        key(),
      );
      expect(missingPhone.statusCode).toBe(400);
      const idempotencyKey = key();
      const booking = { ...next, patient: card };
      const signedIn = await submitSignedIn(booking, idempotencyKey);
      expect(signedIn.statusCode, signedIn.body).toBe(201);
      expect(FirstAppointmentResponseSchema.parse(signedIn.json()).linked).toBe(false);
      const replay = await submitSignedIn(booking, idempotencyKey);
      expect(replay.statusCode).toBe(200);
      expect(FirstAppointmentResponseSchema.parse(replay.json()).linked).toBe(false);
      expect(forwardedSources).toEqual([17, 17]);
      const memberships = await live.deps.storage.memberships.listByUser(
        account.me.userId,
        "patient",
      );
      expect(memberships.map((membership) => membership.clinicId)).toEqual(["alpha"]);
    } finally {
      await live.close();
    }
  });
});
