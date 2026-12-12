import { buildGateway } from "../app";
import { createInjectFetch } from "@mydoc/mock-mydoc/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  AppointmentResponseSchema,
  AvailabilityResponseSchema,
  normalizeMyDocTime,
} from "@mydoc/shared";
import { TtlCache } from "../lib/cache";
import { createHarness, PHONES, TEST_TOKENS } from "./harness";

type Harness = Awaited<ReturnType<typeof createHarness>>;
const url = "/v1/patient/clinics/alpha/appointments";
const branchId = 101;
const doctorId = 1101;
const serviceIds = [1201];
let harness: Harness | undefined;

afterEach(async () => {
  await harness?.close();
  harness = undefined;
});

async function slot(h: Harness, token: string) {
  const request = `/v1/patient/clinics/alpha/availability?branchId=${branchId}&doctorId=${doctorId}&serviceIds=${serviceIds[0]}`;
  const { availableDates } = AvailabilityResponseSchema.parse((await h.get(request, token)).json());
  const day = availableDates[1]!;
  const { times } = AvailabilityResponseSchema.parse(
    (await h.get(`${request}&date=${day}`, token)).json(),
  );
  return { branchId, doctorId, serviceIds, day, time: times[0]!.time };
}

function confirm(h: Harness, token: string, key: string, payload: object) {
  return h.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${token}`, "idempotency-key": key },
    payload,
  });
}

function timedOut() {
  return Object.assign(new Error("simulated timeout"), { name: "TimeoutError" });
}

describe("booking write reliability", () => {
  it("dispatches exactly one MyDoc write when two confirmations reuse the same key", async () => {
    let calls = 0;
    const h = (harness = await createHarness({
      wrapFetch: (fetch) => async (input, init) => {
        if (init?.method === "POST" && String(input).endsWith("/appointments")) calls++;
        return fetch(input, init);
      },
    }));
    const token = (await h.login("patient", PHONES.p1)).tokens.accessToken;
    const body = await slot(h, token);
    const first = await Promise.all([
      confirm(h, token, "same-key", body),
      confirm(h, token, "same-key", body),
    ]);
    expect(first.map((r) => r.statusCode)).toContain(201);
    expect(first.every((r) => [200, 201, 503].includes(r.statusCode))).toBe(true);
    const replay = await confirm(h, token, "same-key", body);
    expect(replay.statusCode).toBe(200);
    expect(replay.json().appointment.id).toBe(
      first.find((r) => r.statusCode === 201)!.json().appointment.id,
    );
    expect(calls).toBe(1);
    expect((await confirm(h, token, "same-key", { ...body, time: "23:45" })).statusCode).toBe(409);
  });

  it("recovers the same journal record after reopening the gateway", async () => {
    let visible = true;
    let writes = 0;
    const h = (harness = await createHarness({
      wrapFetch: (next) => async (input, init) => {
        const pathname = new URL(String(input)).pathname;
        const response = await next(input, init);
        if (init?.method === "POST" && pathname.endsWith("/appointments")) {
          writes++;
          visible = false;
          throw timedOut();
        }
        if (!visible && pathname.endsWith("/journal")) throw timedOut();
        return response;
      },
    }));
    const token = (await h.login("patient", PHONES.p1)).tokens.accessToken;
    const body = await slot(h, token);
    expect((await confirm(h, token, "restart-case-001", body)).statusCode).toBe(503);
    expect(writes).toBe(1);
    await h.app.close();

    const next = createInjectFetch(h.mock);
    const reopened = await buildGateway({
      config: h.deps.config,
      storage: h.deps.storage,
      logger: false,
      mydocFetch: async (input, init) => {
        if (init?.method === "POST") writes++;
        return next(input, init);
      },
    });
    try {
      const retried = await reopened.app.inject({
        method: "POST",
        url,
        headers: { authorization: `Bearer ${token}`, "idempotency-key": "restart-case-001" },
        payload: body,
      });
      expect(retried.statusCode).toBe(200);
      expect(AppointmentResponseSchema.parse(retried.json()).appointment.day).toBe(body.day);
      expect(writes).toBe(1);
    } finally {
      await reopened.app.close();
    }
  });

  it("checks an uncertain booking on retry without writing again", async () => {
    let calls = 0;
    let showJournal = false;
    const h = (harness = await createHarness({
      wrapFetch: (fetch) => async (input, init) => {
        const url = new URL(String(input));
        if (init?.method === "POST" && url.pathname.endsWith("/appointments")) {
          calls++;
          await fetch(input, init);
          throw timedOut();
        }
        if (
          !showJournal &&
          url.pathname.endsWith("/journal") &&
          url.searchParams.has("master_id")
        ) {
          // A row with another service is not evidence that this booking was accepted.
          const response = await fetch(input, init);
          const body = (await response.json()) as { Data: { details: { service_id: number }[] }[] };
          for (const row of body.Data) row.details[0]!.service_id = 987654;
          return Response.json(body);
        }
        return fetch(input, init);
      },
    }));
    const token = (await h.login("patient", PHONES.p1)).tokens.accessToken;
    const body = await slot(h, token);
    for (let count = 0; count < 2; count++) {
      const res = await confirm(h, token, "unknown-key", body);
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toMatchObject({
        code: "LOCK_TIMEOUT",
        fields: { bookingStatus: "unknown" },
      });
    }
    expect(calls).toBe(1);
    showJournal = true;
    const resolved = await confirm(h, token, "unknown-key", body);
    expect(resolved.statusCode).toBe(200);
    expect(AppointmentResponseSchema.parse(resolved.json()).appointment).toMatchObject({
      day: body.day,
      timeFrom: body.time,
      doctor: { id: doctorId },
      place: { branchId },
    });
    expect(calls).toBe(1);
  });

  it("lets MyDoc confirm only one of two patients racing for the same time", async () => {
    const h = (harness = await createHarness());
    const first = (await h.login("patient", PHONES.p1)).tokens.accessToken;
    const second = (await h.login("patient", PHONES.p2)).tokens.accessToken;
    const body = await slot(h, first);
    const res = await Promise.all([
      confirm(h, first, "first-patient", body),
      confirm(h, second, "second-patient", body),
    ]);
    expect(res.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(["SLOT_TAKEN", "NO_WINDOW"]).toContain(
      res.find((r) => r.statusCode === 409)!.json().error.code,
    );

    const journal = await h.mock.inject({
      url: `/api/journal?master_id=${doctorId}&day=${body.day}`,
      headers: { authorization: TEST_TOKENS.alpha },
    });
    const rows = journal.json().Data as {
      branch_id: number;
      rec_status: number;
      timefrom: number;
    }[];
    expect(
      rows.filter(
        (row) =>
          row.branch_id === branchId &&
          row.rec_status === 1 &&
          normalizeMyDocTime(row.timefrom) === body.time,
      ),
    ).toHaveLength(1);
  });
});

it("coalesces reads but never caches an availability response invalidated in flight", async () => {
  const cache = new TtlCache<number>();
  let resolveFirst!: (value: number) => void;
  const first = new Promise<number>((resolve) => {
    resolveFirst = resolve;
  });
  const load = () => first;
  const old = cache.getOrLoad("slots:alpha:doctor", 1000, load);
  const coalesced = cache.getOrLoad("slots:alpha:doctor", 1000, () => Promise.resolve(99));
  cache.deletePrefix("slots:alpha:");
  const latest = cache.getOrLoad("slots:alpha:doctor", 1000, () => Promise.resolve(47));
  resolveFirst(13);
  expect(await Promise.all([old, coalesced, latest])).toEqual([13, 13, 47]);
  expect(cache.get("slots:alpha:doctor")).toBe(47);
});
