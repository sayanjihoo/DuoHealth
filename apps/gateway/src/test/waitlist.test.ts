import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  AppointmentResponseSchema,
  InboxResponseSchema,
  addDaysToMyDocDate,
  secondsToHHMM,
  todayInMyDoc,
  WaitlistResponseSchema,
  WaitlistStatsSchema,
  type AuthResponse,
} from "@mydoc/shared";
import { createHarness, PHONES, TEST_TOKENS } from "./harness";

type Harness = Awaited<ReturnType<typeof createHarness>>;

let h: Harness;
let p1: AuthResponse;
let p2: AuthResponse;
let d2: AuthResponse;
const MIS = { authorization: TEST_TOKENS.alpha };
const AVAIL = "/api/bookingavailability?branch_id=101&service_ids=1203&staff_id=1103";

const settle = () => new Promise((r) => setTimeout(r, 30));

/** Days of Нурланов (1103) in «Альфа» that MyDoc reports as free. */
async function freeDays(): Promise<string[]> {
  return (await h.mock.inject({ url: AVAIL, headers: MIS })).json().Data.available_dates;
}

/** Books every free window of the day from the clinic desktop (patient 1502). */
async function fillDay(day: string): Promise<number[]> {
  const ids: number[] = [];
  for (let i = 0; i < 40; i += 1) {
    const slots = (await h.mock.inject({ url: `${AVAIL}&datetime=${day}`, headers: MIS })).json()
      .Data.slots as { from: number }[];
    if (!slots.length) break;
    const res = await h.mock.inject({
      method: "POST",
      url: "/api/appointments",
      headers: MIS,
      payload: {
        branch_id: 101,
        master_id: 1103,
        service_ids: "1203",
        day,
        time_from: secondsToHHMM(slots[0]!.from),
        country_id: 1,
        source: 1,
        cl_id: 1502,
      },
    });
    ids.push(res.json().Data.id);
  }
  return ids;
}

const inbox = async (token: string) =>
  InboxResponseSchema.parse((await h.get("/v1/inbox", token)).json());

beforeAll(async () => {
  h = await createHarness();
  p1 = await h.login("patient", PHONES.p1);
  p2 = await h.login("patient", PHONES.p2);
  d2 = await h.login("doctor", PHONES.d2);
});
afterAll(async () => {
  await h.close();
});

describe("change feed → inbox (ТЗ 4.11, 5.11, 10)", () => {
  it("puts neutral lines into the patient's and the doctor's inbox", async () => {
    const day = (await freeDays())[4]!;
    const slots = (await h.mock.inject({ url: `${AVAIL}&datetime=${day}`, headers: MIS })).json()
      .Data.slots as { from: number }[];
    const time = secondsToHHMM(slots[0]!.from);
    const res = await h.app.inject({
      method: "POST",
      url: "/v1/patient/clinics/alpha/appointments",
      headers: {
        authorization: `Bearer ${p1.tokens.accessToken}`,
        "idempotency-key": `inbox-${Date.now()}`,
      },
      payload: { branchId: 101, serviceIds: [1203], doctorId: 1103, day, time },
    });
    expect(res.statusCode).toBe(201);

    expect(await h.deps.sync.tick()).toBeGreaterThan(0);

    const doctor = await inbox(d2.tokens.accessToken);
    const line = doctor.items.find((i) => i.kind === "appointment.created" && i.day === day);
    expect(line).toMatchObject({
      title: "Новая запись",
      time,
      clinicName: "Демо-клиника «Альфа»",
      read: false,
    });
    const patient = await inbox(p1.tokens.accessToken);
    expect(patient.items.some((i) => i.kind === "appointment.created" && i.day === day)).toBe(true);

    // Neutral: no names, services or doctors in the stored texts
    const all = JSON.stringify([doctor, patient]);
    for (const secret of ["Серикова", "Нурланов", "кардиолог", "Консультация"]) {
      expect(all).not.toContain(secret);
    }

    // P2 gets nothing about P1's visit
    const other = await inbox(p2.tokens.accessToken);
    expect(other.items.some((i) => i.day === day && i.time === time)).toBe(false);

    // History is not replayed: a second tick has nothing new
    expect(await h.deps.sync.tick()).toBe(0);

    await h.app.inject({
      method: "POST",
      url: "/v1/inbox/read",
      headers: { authorization: `Bearer ${d2.tokens.accessToken}` },
      payload: { ids: "all" },
    });
    expect((await inbox(d2.tokens.accessToken)).unread).toBe(0);
  });
});

describe("waitlist (case, section 6)", () => {
  it("offers a slot freed by a cancellation in the MIS, and books it in one tap", async () => {
    const day = (await freeDays())[2]!;
    const desktop = await fillDay(day);
    expect(desktop.length).toBeGreaterThan(2);
    await h.deps.sync.tick();

    const sub = await h.app.inject({
      method: "POST",
      url: "/v1/patient/waitlist",
      headers: { authorization: `Bearer ${p1.tokens.accessToken}` },
      payload: {
        clinicId: "alpha",
        branchId: 101,
        doctorId: 1103,
        serviceIds: [1203],
        dateFrom: day,
        dateTo: day,
      },
    });
    expect(sub.statusCode).toBe(201);
    await settle();
    // The day is full — nothing to offer yet
    expect(
      (await inbox(p1.tokens.accessToken)).items.some((i) => i.kind === "waitlist.offer"),
    ).toBe(false);

    // The clinic cancels one visit in the desktop
    const cancelled = desktop[1]!;
    const del = await h.mock.inject({
      method: "DELETE",
      url: `/api/appointments/${cancelled}?branch_id=101`,
      headers: MIS,
    });
    expect(del.statusCode).toBe(200);
    await h.deps.sync.tick();

    const offer = (await inbox(p1.tokens.accessToken)).items.find(
      (i) => i.kind === "waitlist.offer",
    );
    expect(offer).toMatchObject({ title: "Появилось более раннее время", day });
    expect(offer!.offerId).toBeTruthy();

    // P2 cannot take P1's offer
    const foreign = await h.app.inject({
      method: "POST",
      url: `/v1/patient/waitlist/offers/${offer!.offerId}/accept`,
      headers: { authorization: `Bearer ${p2.tokens.accessToken}` },
    });
    expect(foreign.statusCode).toBe(404);

    const accept = () =>
      h.app.inject({
        method: "POST",
        url: `/v1/patient/waitlist/offers/${offer!.offerId}/accept`,
        headers: { authorization: `Bearer ${p1.tokens.accessToken}` },
      });
    const first = await accept();
    expect(first.statusCode).toBe(200);
    const appointment = AppointmentResponseSchema.parse(first.json()).appointment;
    expect(appointment).toMatchObject({ day, timeFrom: offer!.time });
    // A double tap does not book twice
    const again = await accept();
    expect(again.json().appointment.id).toBe(appointment.id);

    const list = WaitlistResponseSchema.parse(
      (await h.get("/v1/patient/waitlist", p1.tokens.accessToken)).json(),
    );
    expect(list.subscriptions[0]).toMatchObject({ status: "fulfilled" });
    expect(list.subscriptions[0]!.offers[0]!.outcome).toBe("booked");

    const stats = WaitlistStatsSchema.parse(
      (await h.app.inject({ url: "/v1/meta/waitlist" })).json(),
    );
    expect(stats.slotsFilled).toBeGreaterThanOrEqual(1);
  });

  it("«Хочу раньше» moves the patient's own visit to an earlier free time", async () => {
    const day = (await freeDays())[5]!;
    const slots = (await h.mock.inject({ url: `${AVAIL}&datetime=${day}`, headers: MIS })).json()
      .Data.slots as { from: number; to: number }[];
    const lastWindow = slots.at(-1)!;
    const late = secondsToHHMM(lastWindow.to - 30 * 60);
    const booked = AppointmentResponseSchema.parse(
      (
        await h.app.inject({
          method: "POST",
          url: "/v1/patient/clinics/alpha/appointments",
          headers: {
            authorization: `Bearer ${p1.tokens.accessToken}`,
            "idempotency-key": `late-${Date.now()}`,
          },
          payload: { branchId: 101, serviceIds: [1203], doctorId: 1103, day, time: late },
        })
      ).json(),
    ).appointment;

    const sub = await h.app.inject({
      method: "POST",
      url: "/v1/patient/waitlist",
      headers: { authorization: `Bearer ${p1.tokens.accessToken}` },
      payload: {
        clinicId: "alpha",
        branchId: 101,
        doctorId: 1103,
        serviceIds: [1203],
        dateFrom: day,
        dateTo: day,
        appointmentId: booked.id,
      },
    });
    expect(sub.statusCode).toBe(201);
    expect(sub.json().subscription.appointmentStart).toBe(`${booked.day} ${booked.timeFrom}`);
    const offer = await vi.waitFor(async () => {
      const item = (await inbox(p1.tokens.accessToken)).items.find(
        (i) => i.kind === "waitlist.offer" && i.appointmentId === booked.id,
      );
      if (!item?.offerId) throw new Error("Expected an earlier slot offer in the inbox");
      return item;
    });
    expect(`${offer.day} ${offer.time}` < `${booked.day} ${booked.timeFrom}`).toBe(true);

    const res = await h.app.inject({
      method: "POST",
      url: `/v1/patient/waitlist/offers/${offer.offerId}/accept`,
      headers: { authorization: `Bearer ${p1.tokens.accessToken}` },
    });
    expect(res.statusCode).toBe(200);
    // the same visit, moved — not a second booking
    expect(res.json().appointment).toMatchObject({ id: booked.id, timeFrom: offer.time });
    const replay = await h.app.inject({
      method: "POST",
      url: `/v1/patient/waitlist/offers/${offer.offerId}/accept`,
      headers: { authorization: `Bearer ${p1.tokens.accessToken}` },
    });
    expect(replay.json().appointment).toMatchObject({ id: booked.id, timeFrom: offer.time });
  });

  it("only patients use the waitlist, with a limit of active subscriptions", async () => {
    expect((await h.get("/v1/patient/waitlist", d2.tokens.accessToken)).statusCode).toBe(403);
    const day = (await freeDays())[6]!;
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      const res = await h.app.inject({
        method: "POST",
        url: "/v1/patient/waitlist",
        headers: { authorization: `Bearer ${p2.tokens.accessToken}` },
        payload: {
          clinicId: "alpha",
          branchId: 101,
          doctorId: [1101, 1102, 1103, 1101, 1102, 1103, 1101][i],
          serviceIds: [[1201], [1202], [1203], [1204], [1202], [1204], [1201]][i],
          dateFrom: day,
          dateTo: day,
        },
      });
      statuses.push(res.statusCode);
    }
    expect(statuses.filter((s) => s === 201).length).toBeLessThanOrEqual(5);
    expect(statuses).toContain(409);
  });
});

it("offers only the matching evening and counts a race and its retries once", async () => {
  const demo = await createHarness();
  try {
    const first = await demo.login("patient", PHONES.p1);
    const second = await demo.login("patient", PHONES.p2);
    const day = addDaysToMyDocDate(todayInMyDoc(), 4);
    const excluded = addDaysToMyDocDate(day, -1);
    const daytime = await demo.mock.inject({ url: `${AVAIL}&datetime=${day}`, headers: MIS });
    expect(daytime.json().Data.slots).toEqual(
      expect.arrayContaining([expect.objectContaining({ from: expect.any(Number) })]),
    );
    expect(daytime.json().Data.slots.some((slot: { from: number }) => slot.from < 18 * 3600)).toBe(
      true,
    );
    const hold = await demo.mock.inject({
      method: "POST",
      url: "/api/appointments",
      headers: MIS,
      payload: {
        branch_id: 101,
        master_id: 1103,
        service_ids: "1203",
        day,
        time_from: "18:20",
        country_id: 1,
        source: 1,
        cl_id: 1503,
      },
    });
    expect(hold.statusCode).toBe(200);
    expect(hold.json().Data.id).toBeGreaterThan(0);

    const post = (token: string, url: string, payload?: object) =>
      demo.app.inject({
        method: "POST",
        url,
        headers: { authorization: `Bearer ${token}` },
        ...(payload ? { payload } : {}),
      });
    const notifications = async (token: string) =>
      InboxResponseSchema.parse((await demo.get("/v1/inbox", token)).json()).items.filter(
        (item) => item.kind === "waitlist.offer",
      );
    const prefs = {
      after: "18:00",
      afterExclusive: true,
      before: "18:20",
      excludedWeekdays: [new Date(excluded).getUTCDay()],
    };
    const params = {
      clinicId: "alpha",
      doctorId: 1103,
      branchId: 101,
      serviceIds: [1203],
      dateFrom: excluded,
      dateTo: day,
    };
    const empty = await post(first.tokens.accessToken, "/v1/patient/waitlist", {
      ...params,
      dateTo: excluded,
      preferences: prefs,
    });
    expect(empty.statusCode).toBe(400);
    for (const patient of [first, second]) {
      const result = await post(patient.tokens.accessToken, "/v1/patient/waitlist", {
        ...params,
        preferences: prefs,
      });
      expect(result.statusCode).toBe(201);
      expect(result.json().subscription.preferences).toEqual(prefs);
    }
    await demo.deps.waitlist.onSlotFreed("alpha", 1103, day);
    expect(await notifications(first.tokens.accessToken)).toEqual([]);

    const removed = await demo.mock.inject({
      method: "DELETE",
      url: `/api/appointments/${hold.json().Data.id}?branch_id=101`,
      headers: MIS,
    });
    expect(removed.statusCode).toBe(200);
    await demo.deps.waitlist.onSlotFreed("alpha", 1103, day);
    const [offerA] = await notifications(first.tokens.accessToken);
    const [offerB] = await notifications(second.tokens.accessToken);
    expect(offerA).toMatchObject({ day, time: "18:20" });
    expect(offerB).toMatchObject({ day, time: "18:20" });
    const accept = (patient: AuthResponse, id: string) =>
      post(patient.tokens.accessToken, `/v1/patient/waitlist/offers/${id}/accept`);
    const race = await Promise.all([
      accept(first, offerA!.offerId!),
      accept(second, offerB!.offerId!),
    ]);
    expect(race.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const index = race.findIndex((r) => r.statusCode === 200);
    const replay = await accept([first, second][index]!, [offerA, offerB][index]!.offerId!);
    expect(replay.json().appointment.id).toBe(race[index]!.json().appointment.id);

    const stats = (await demo.app.inject({ url: "/v1/meta/waitlist?clinicId=alpha" })).json();
    expect(stats).toMatchObject({
      subscriptions: 2,
      offersSent: 2,
      offersAccepted: 2,
      slotsFilled: 1,
      offersExpired: 0,
      windowHistory: {
        appointmentId: replay.json().appointment.id,
        day,
        time: "18:20",
        acceptedAt: expect.any(String),
        bookedAt: expect.any(String),
      },
      medianTimeToBookSeconds: expect.any(Number),
      source: "demo",
    });
    const beta = (await demo.app.inject({ url: "/v1/meta/waitlist?clinicId=beta" })).json();
    expect(beta).toMatchObject({
      windowHistory: null,
      subscriptions: 0,
      offersSent: 0,
      offersAccepted: 0,
      slotsFilled: 0,
    });
  } finally {
    await demo.close();
  }
});

it("expires an offer at its deadline while retaining the original subscription", async () => {
  let clock = Date.now();
  const demo = await createHarness({ now: () => clock, config: { ACCESS_TOKEN_TTL_SEC: "3600" } });
  try {
    const patient = await demo.login("patient", PHONES.p1);
    const day = addDaysToMyDocDate(todayInMyDoc(new Date(clock)), 4);
    const sentAt = new Date(clock);
    const sub = {
      id: "62fead5d-53db-48fa-a308-9cace0bdaa9c",
      userId: patient.me.userId,
      clinicId: "alpha",
      branchId: 101,
      doctorId: 1103,
      serviceIds: [1203],
      dateFrom: day,
      dateTo: day,
      preferences: { after: "18:00" },
      appointmentId: null,
      appointmentStart: null,
      status: "active" as const,
      createdAt: sentAt,
    };
    const offerId = "50b90455-e159-45cc-8d69-bb671111ac4b";
    await demo.deps.storage.waitlist.create(sub);
    await demo.deps.storage.waitlist.addOffer({
      id: offerId,
      subscriptionId: sub.id,
      clinicId: sub.clinicId,
      day,
      time: "18:20",
      sentAt,
      outcome: "sent",
    });
    const { subscriptions } = (
      await demo.get("/v1/patient/waitlist", patient.tokens.accessToken)
    ).json();
    const deadline = Date.parse(subscriptions[0].offers[0].expiresAt);
    const stats = async () =>
      (await demo.app.inject({ url: "/v1/meta/waitlist?clinicId=alpha" })).json();
    clock = deadline - 1;
    expect((await stats()).offersExpired).toBe(0);
    for (const now of [deadline, deadline + 1]) {
      clock = now;
      const attempt = await demo.app.inject({
        method: "POST",
        url: `/v1/patient/waitlist/offers/${offerId}/accept`,
        headers: { authorization: `Bearer ${patient.tokens.accessToken}` },
      });
      expect(attempt.statusCode).toBe(409);
      expect(attempt.json().error.message).toContain("Срок предложения истёк");
    }
    expect(await stats()).toMatchObject({ offersExpired: 1, offersAccepted: 0, slotsFilled: 0 });
    expect(await demo.deps.storage.waitlist.get(sub.id)).toMatchObject({
      status: "active",
      preferences: { after: "18:00" },
    });
  } finally {
    await demo.close();
  }
});
