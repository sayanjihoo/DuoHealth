import { expect, it } from "vitest";
import { addDaysToMyDocDate, todayInMyDoc, type CreateAppointmentBody } from "@mydoc/shared";
import { availability, createAppointment } from "../patient/appointments";
import { createHarness, TEST_TOKENS } from "./harness";

it("rechecks the live branch, service duration and current slot before creating one record", async () => {
  const calls: { path: string; method: string; body: unknown }[] = [];
  const now = new Date();
  const day = addDaysToMyDocDate(todayInMyDoc(now), 1);
  let duration = 1_200;
  let free = true;
  let responseDay: string | null = day;
  const h = await createHarness({
    config: {
      MYDOC_CLINIC_CHECK_TOKEN: TEST_TOKENS.alpha,
      MYDOC_CLINIC_CHECK_NAME: "Synthetic upstream contract",
      MYDOC_CLINIC_CHECK_URL: "https://live.test/api",
      MYDOC_CLINIC_CHECK_SOURCE_ID: "1",
    },
    wrapFetch: (delegate) => (input, init) => {
      const url = new URL(String(input));
      const path = url.pathname;
      const method = init?.method ?? "GET";
      calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url.host === "live.test") {
        if (path.endsWith("/bookingavailability")) {
          return Promise.resolve(
            Response.json({
              IsSuccess: true,
              Data: {
                date: responseDay,
                master_id: 201,
                service_ids: [301],
                min_duration: 1200,
                available_dates: [day],
                slots: free ? [{ from: 32_400, to: 33_600 }] : [],
              },
              Pagination: null,
            }),
          );
        }
        if (path.endsWith("/services") && url.searchParams.has("id")) {
          return Promise.resolve(
            Response.json({
              IsSuccess: true,
              Data: [
                {
                  id: 301,
                  branch_id: 101,
                  status: 1,
                  duration,
                },
              ],
              Pagination: null,
            }),
          );
        }
        if (method === "POST") {
          // An upstream rejection proves the write reached the transport without creating a record.
          return Promise.resolve(
            Response.json({
              IsSuccess: false,
              Error: "Выбранное время уже занято. Выберите другое.",
              Data: null,
            }),
          );
        }
      }
      return delegate(input, init);
    },
  });
  try {
    const { deps } = h;
    const user = await deps.storage.users.create({
      phone: "77000009876",
      displayName: "Synthetic",
    });
    const { session } = await deps.sessions.create(user, ["patient"], "patient", null);
    const membership = {
      userId: user.id,
      role: "patient" as const,
      clinicId: "check",
      mydocPatientId: 123,
      mydocUserId: null,
      branchIds: [],
      linkedAt: now,
      linkedBy: "iin" as const,
    };
    const selection = { branchId: 101, serviceIds: [301], doctorId: 201 };
    const write = (patch: Partial<CreateAppointmentBody> = {}) =>
      createAppointment(
        deps,
        { user, session, role: "patient" },
        membership,
        { ...selection, day, time: "09:00", ...patch },
        "verified-test-key",
        now,
      );
    responseDay = null;
    expect((await availability(deps, "check", { ...selection, date: day }, now)).times).toEqual([]);
    responseDay = day;
    expect((await availability(deps, "check", selection, now)).times[0]?.time).toBe("09:00");
    await expect(write({ branchId: 999 })).rejects.toMatchObject({ code: "NO_WINDOW" });
    free = false;
    await expect(write()).rejects.toMatchObject({ code: "NO_WINDOW" });
    free = true;
    duration = 1_800;
    await expect(write()).rejects.toMatchObject({ code: "NO_WINDOW" });
    duration = 0;
    await expect(write()).rejects.toMatchObject({ code: "NO_WINDOW" });
    duration = 1_200;
    expect(calls.filter(({ method }) => method === "POST")).toHaveLength(0);
    await expect(write()).rejects.toMatchObject({ method: "POST", path: "/appointments" });
    expect(calls.filter(({ method }) => method === "POST")).toEqual([
      {
        method: "POST",
        path: "/api/appointments",
        body: {
          branch_id: 101,
          master_id: 201,
          service_ids: "301",
          day,
          time_from: "09:00",
          country_id: 1,
          source: 1,
          cl_id: 123,
        },
      },
    ]);
  } finally {
    await h.close();
  }
});
