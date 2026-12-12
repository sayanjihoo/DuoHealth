import { expect, it } from "vitest";
import { addDaysToMyDocDate, AppointmentResponseSchema, todayInMyDoc } from "@mydoc/shared";
import { createHarness, PHONES } from "./harness";

it("confirms a visit once, scopes it to its owner and rejects a changed or cancelled visit", async () => {
  const h = await createHarness();
  try {
    const [owner, other] = await Promise.all([
      h.login("patient", PHONES.p1),
      h.login("patient", PHONES.p2),
    ]);
    const token = owner.tokens.accessToken;
    const headers = { authorization: `Bearer ${token}` };
    const visits = "/v1/patient/clinics/alpha/appointments";
    const day = addDaysToMyDocDate(todayInMyDoc(), 3);
    const availability = (
      await h.get(
        `/v1/patient/clinics/alpha/availability?branchId=101&doctorId=1103&serviceIds=1203&date=${day}`,
        token,
      )
    ).json();
    const [first, second] = availability.times;
    const body = { branchId: 101, doctorId: 1103, serviceIds: [1203], day, time: first.time };
    const booked = await h.app.inject({
      method: "POST",
      url: visits,
      headers: { ...headers, "idempotency-key": "pilot-attendance-test" },
      payload: body,
    });
    expect(booked.statusCode).toBe(201);
    const id = booked.json().appointment.id;
    const path = `${visits}/${id}`;
    const current = async () =>
      AppointmentResponseSchema.parse((await h.get(path, token)).json()).appointment;
    const status = (await current()).attendance!;
    expect(status.confirmed).toBe(false);
    const confirm = (accessToken: string, revision: string) =>
      h.app.inject({
        method: "PUT",
        url: `${path}/attendance`,
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { revision },
      });
    expect((await confirm(other.tokens.accessToken, status.revision)).statusCode).toBe(404);
    const responses = await Promise.all([
      confirm(token, status.revision),
      confirm(token, status.revision),
    ]);
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
    expect((await current()).attendance?.confirmed).toBe(true);
    const moved = await h.app.inject({
      method: "PATCH",
      url: path,
      headers,
      payload: { ...body, time: second.time },
    });
    expect(moved.statusCode).toBe(200);
    expect((await confirm(token, status.revision)).statusCode).toBe(409);
    const next = (await current()).attendance!;
    expect(next.confirmed).toBe(false);
    expect(next.revision).not.toBe(status.revision);
    expect((await h.app.inject({ method: "DELETE", url: path, headers })).statusCode).toBe(200);
    expect((await confirm(token, next.revision)).statusCode).toBe(409);
    expect((await current()).attendance).toBeUndefined();
  } finally {
    await h.close();
  }
});
