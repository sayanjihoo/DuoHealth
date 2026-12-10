import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  AppointmentResponseSchema,
  AuthResponseSchema,
  DeviceResponseSchema,
  InboxResponseSchema,
  NotificationSettingsResponseSchema,
  secondsToHHMM,
  type AuthResponse,
  type NotificationEvent,
  type Role,
} from "@mydoc/shared";
import { createHarness, PHONES, TEST_TOKENS } from "./harness";

type Harness = Awaited<ReturnType<typeof createHarness>>;

let h: Harness;
let p1: AuthResponse;
let d2: AuthResponse;
const MIS = { authorization: TEST_TOKENS.alpha };
const AVAIL = "/api/bookingavailability?branch_id=101&service_ids=1203&staff_id=1103";
const TOKEN = {
  p1: "ExponentPushToken[p1-phone-0000000000]",
  d2: "ExponentPushToken[d2-phone-0000000000]",
  shared: "ExponentPushToken[shared-phone-000000]",
};

const bearer = (auth: AuthResponse) => ({ authorization: `Bearer ${auth.tokens.accessToken}` });

const registerDevice = async (auth: AuthResponse, expoPushToken: string) =>
  h.app.inject({
    method: "POST",
    url: "/v1/devices",
    headers: bearer(auth),
    payload: { expoPushToken, platform: "android" },
  });

const settings = async (auth: AuthResponse) =>
  NotificationSettingsResponseSchema.parse(
    (await h.get("/v1/notification-settings", auth.tokens.accessToken)).json(),
  );

const setPush = (auth: AuthResponse, event: NotificationEvent, push: boolean) =>
  h.app.inject({
    method: "PUT",
    url: "/v1/notification-settings",
    headers: bearer(auth),
    payload: { settings: [{ event, push }] },
  });

const pushesTo = (token: string) => h.push.sent.filter((m) => m.to === token);

/** An inbox line for a user, as the change feed or the waitlist would make it. */
const deliver = (auth: AuthResponse, role: Role, kind: NotificationEvent) =>
  h.deps.notifications.deliver({
    id: randomUUID(),
    userId: auth.me.userId,
    role,
    clinicId: "alpha",
    kind,
    title: "t",
    body: "b",
    appointmentId: null,
    offerId: null,
    day: null,
    time: null,
    createdAt: new Date(),
    readAt: null,
  });

beforeAll(async () => {
  h = await createHarness();
  p1 = await h.login("patient", PHONES.p1);
  d2 = await h.login("doctor", PHONES.d2);
});
afterAll(async () => {
  await h.close();
});

describe("push settings (ТЗ 8.2, AGENTS.md §8.9)", () => {
  it("defaults: no push for what WhatsApp already sends, push for the rest", async () => {
    const patient = await settings(p1);
    expect(patient).toMatchObject({ role: "patient", devices: 0, pushEnabled: true });
    expect(Object.fromEntries(patient.settings.map((s) => [s.event, s.push]))).toEqual({
      "waitlist.offer": true,
      "visit.results": true,
      "appointment.created": false,
      "appointment.updated": false,
      "appointment.cancelled": false,
    });
    const doctor = await settings(d2);
    expect(Object.fromEntries(doctor.settings.map((s) => [s.event, s.push]))).toEqual({
      "appointment.created": false,
      "appointment.updated": true,
      "appointment.cancelled": true,
    });
    expect(doctor.settings.find((s) => s.event === "appointment.created")?.whatsapp).toBe(true);
  });

  it("keeps the user's choice per role and rejects events of the other role", async () => {
    const res = await setPush(p1, "appointment.created", true);
    expect(res.statusCode).toBe(200);
    const created = NotificationSettingsResponseSchema.parse(res.json()).settings.find(
      (s) => s.event === "appointment.created",
    );
    expect(created).toMatchObject({ push: true, pushByDefault: false });

    const wrong = await setPush(d2, "waitlist.offer", true);
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.code).toBe("VALIDATION");
    // The doctor's own settings did not move
    expect((await settings(d2)).settings.find((s) => s.event === "appointment.created")?.push).toBe(
      false,
    );
  });

  it("needs a session", async () => {
    expect((await h.app.inject({ url: "/v1/notification-settings" })).statusCode).toBe(401);
    expect(
      (
        await h.app.inject({
          method: "POST",
          url: "/v1/devices",
          payload: { expoPushToken: TOKEN.p1, platform: "ios" },
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe("devices", () => {
  it("accepts only Expo push tokens and binds the phone to the session", async () => {
    expect((await registerDevice(p1, "not-a-token")).statusCode).toBe(400);
    const res = await registerDevice(p1, TOKEN.p1);
    expect(res.statusCode).toBe(201);
    expect(DeviceResponseSchema.parse(res.json()).device.platform).toBe("android");
    // registering again does not add a second device
    expect((await registerDevice(p1, TOKEN.p1)).statusCode).toBe(201);
    expect((await settings(p1)).devices).toBe(1);
  });

  it("does not let another user remove the device", async () => {
    const own = DeviceResponseSchema.parse((await registerDevice(d2, TOKEN.d2)).json()).device;
    const foreign = await h.app.inject({
      method: "DELETE",
      url: `/v1/devices/${own.id}`,
      headers: bearer(p1),
    });
    expect(foreign.statusCode).toBe(404);
    expect((await settings(d2)).devices).toBe(1);
  });
});

describe("push from MyDoc's change feed (ТЗ 4.11, 5.11, 10.5)", () => {
  it("sends neutral pushes to those who want them, with the inbox id only", async () => {
    const before = h.push.sent.length;
    const day = (
      (await h.mock.inject({ url: AVAIL, headers: MIS })).json().Data.available_dates as string[]
    )[3]!;
    const slots = (await h.mock.inject({ url: `${AVAIL}&datetime=${day}`, headers: MIS })).json()
      .Data.slots as { from: number }[];
    const time = secondsToHHMM(slots[0]!.from);
    const booked = await h.app.inject({
      method: "POST",
      url: "/v1/patient/clinics/alpha/appointments",
      headers: { ...bearer(p1), "idempotency-key": `push-${Date.now()}` },
      payload: { branchId: 101, serviceIds: [1203], doctorId: 1103, day, time },
    });
    expect(booked.statusCode).toBe(201);
    const appointment = AppointmentResponseSchema.parse(booked.json()).appointment;
    await h.deps.sync.tick();

    // P1 turned on "new appointment"; the doctor keeps it off (WhatsApp already tells him)
    const toPatient = pushesTo(TOKEN.p1);
    expect(toPatient).toHaveLength(1);
    expect(pushesTo(TOKEN.d2)).toHaveLength(0);
    const inbox = InboxResponseSchema.parse(
      (await h.get("/v1/inbox", p1.tokens.accessToken)).json(),
    );
    const line = inbox.items.find((i) => i.kind === "appointment.created" && i.day === day)!;
    expect(toPatient[0]).toEqual({
      to: TOKEN.p1,
      title: "MyDoc",
      body: "Есть обновление по вашей записи. Откройте MyDoc.",
      data: { inboxId: line.id, role: "patient", kind: "appointment.created" },
    });

    // The cancellation reaches the doctor by push (WhatsApp does not), the patient only in the inbox
    const del = await h.app.inject({
      method: "DELETE",
      url: `/v1/patient/clinics/alpha/appointments/${appointment.id}?reason=${encodeURIComponent("Не смогу прийти")}`,
      headers: bearer(p1),
    });
    expect(del.statusCode).toBe(200);
    await h.deps.sync.tick();
    expect(pushesTo(TOKEN.d2)).toHaveLength(1);
    expect(pushesTo(TOKEN.d2)[0]!.body).toBe("Есть изменения в вашем расписании. Откройте MyDoc.");
    expect(pushesTo(TOKEN.p1)).toHaveLength(1);

    // Nothing medical, no clinic, no date or time left the gateway
    const wire = JSON.stringify(h.push.sent.slice(before));
    for (const secret of [
      day,
      time,
      "Альфа",
      "Нурланов",
      "Серикова",
      "Консультация",
      "кардиолог",
    ]) {
      expect(wire).not.toContain(secret);
    }
  });

  it("follows the role active on the phone", async () => {
    // Нурланов is a doctor and a patient; his phone is in the doctor role now.
    const before = pushesTo(TOKEN.d2).length;
    await deliver(d2, "patient", "waitlist.offer");
    expect(pushesTo(TOKEN.d2)).toHaveLength(before);

    const switched = await h.app.inject({
      method: "POST",
      url: "/v1/me/active-role",
      headers: bearer(d2),
      payload: { role: "patient" },
    });
    expect(switched.statusCode).toBe(200);
    await deliver(d2, "patient", "waitlist.offer");
    expect(pushesTo(TOKEN.d2)).toHaveLength(before + 1);
    expect(pushesTo(TOKEN.d2).at(-1)!.body).toBe(
      "Появилось более раннее время для вашей записи. Откройте MyDoc.",
    );
    // …and the doctor's events no longer reach this phone
    await deliver(d2, "doctor", "appointment.cancelled");
    expect(pushesTo(TOKEN.d2)).toHaveLength(before + 1);
    d2 = AuthResponseSchema.parse(switched.json());
  });

  it("stops at logout, and a token moves to whoever signs in on the phone", async () => {
    const p2 = await h.login("patient", PHONES.p2);
    expect((await registerDevice(p2, TOKEN.shared)).statusCode).toBe(201);
    await deliver(p2, "patient", "waitlist.offer");
    expect(pushesTo(TOKEN.shared)).toHaveLength(1);

    const out = await h.app.inject({ method: "POST", url: "/v1/auth/logout", headers: bearer(p2) });
    expect(out.statusCode).toBe(204);
    await deliver(p2, "patient", "waitlist.offer");
    expect(pushesTo(TOKEN.shared)).toHaveLength(1);

    // Another person signs in on the same phone: P2's events never reach it again
    const p2again = await h.login("patient", PHONES.p2);
    expect((await registerDevice(p2again, TOKEN.shared)).statusCode).toBe(201);
    const p1b = await h.login("patient", PHONES.p1);
    expect((await registerDevice(p1b, TOKEN.shared)).statusCode).toBe(201);
    await deliver(p2again, "patient", "waitlist.offer");
    expect(pushesTo(TOKEN.shared)).toHaveLength(1);
    expect((await settings(p2again)).devices).toBe(0);
  });

  it("forgets phones Expo no longer knows and survives a push outage", async () => {
    h.push.unregistered.add(TOKEN.p1);
    await deliver(p1, "patient", "waitlist.offer");
    expect((await settings(p1)).devices).toBe(0);
    h.push.unregistered.delete(TOKEN.p1);

    expect((await registerDevice(p1, TOKEN.p1)).statusCode).toBe(201);
    const send = h.push.send.bind(h.push);
    h.push.send = () => Promise.reject(new Error(`${TOKEN.p1}: network down`));
    try {
      await expect(deliver(p1, "patient", "waitlist.offer")).resolves.toBeUndefined();
    } finally {
      h.push.send = send;
    }
    const inbox = InboxResponseSchema.parse(
      (await h.get("/v1/inbox", p1.tokens.accessToken)).json(),
    );
    expect(inbox.items.filter((i) => i.kind === "waitlist.offer").length).toBeGreaterThan(0);
  });

  it("removes the device on request", async () => {
    const own = DeviceResponseSchema.parse((await registerDevice(p1, TOKEN.p1)).json()).device;
    const res = await h.app.inject({
      method: "DELETE",
      url: `/v1/devices/${own.id}`,
      headers: bearer(p1),
    });
    expect(res.statusCode).toBe(204);
    expect((await settings(p1)).devices).toBe(0);
  });
});
