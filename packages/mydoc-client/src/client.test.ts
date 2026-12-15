import { describe, expect, it } from "vitest";
import { AppError } from "@mydoc/shared";
import { MyDocClient } from "./client";
import { MyDocError, matchMyDocErrorText, toAppError } from "./errors";
import { createClinicLimiter, PRIORITY } from "./limiter";

interface Call {
  url: URL;
  init: RequestInit;
}

function fakeFetch(handler: (call: Call, index: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: new URL(String(input)), init: init ?? {} };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as typeof fetch;
  return { fn, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ok = (Data: unknown, Pagination: unknown = null) =>
  json({ IsSuccess: true, Error: null, Data, Pagination });

function makeClient(fetchFn: typeof fetch, minTimeMs = 0) {
  return new MyDocClient({
    baseUrl: "https://mydoc.test/api/",
    token: "secret-token",
    clinicId: "alpha",
    limiter: createClinicLimiter({ minTimeMs }),
    fetch: fetchFn,
    retryDelayMs: () => 1,
  });
}

describe("MyDocClient transport", () => {
  it("reads visits from /patientseeing and switches once to the documented /patient-seeing", async () => {
    const { fn, calls } = fakeFetch(({ url }) =>
      url.pathname.endsWith("/patientseeing")
        ? json({ IsSuccess: false, Error: "Ресурс не найден", Data: null, Pagination: null })
        : ok([{ id: 55, patient_id: 1 }], { HasMore: false, NextCursor: null }),
    );
    const client = makeClient(fn);
    const first = await client.patientSeeing({ patient_id: 1 }, { maxPages: 1 });
    expect(first.items.map((v) => v.id)).toEqual([55]);
    await client.patientSeeing({ patient_id: 1 }, { maxPages: 1 });
    expect(calls.map((c) => c.url.pathname)).toEqual([
      "/api/patientseeing",
      "/api/patient-seeing",
      "/api/patient-seeing",
    ]);
  });

  it("does not hide a real error behind the route fallback", async () => {
    const { fn, calls } = fakeFetch(() => json({ error: "boom" }, 500));
    await expect(
      makeClient(fn).patientSeeing({ patient_id: 1 }, { maxPages: 1 }),
    ).rejects.toThrow();
    expect(calls.every((c) => c.url.pathname === "/api/patientseeing")).toBe(true);
  });

  it("sends the raw token without Bearer and encodes the query", async () => {
    const { fn, calls } = fakeFetch(() => ok([{ id: 1 }]));
    const client = makeClient(fn);
    await client.bookingStaff({ branch_id: 3, service_ids: "10,11" });
    const call = calls[0]!;
    expect(new Headers(call.init.headers).get("Authorization")).toBe("secret-token");
    expect(call.url.pathname).toBe("/api/bookingstaff");
    expect(call.url.searchParams.get("branch_id")).toBe("3");
    expect(call.url.searchParams.get("service_ids")).toBe("10,11");
  });

  it("skips empty query values", async () => {
    const { fn, calls } = fakeFetch(() => ok([], null));
    await makeClient(fn).journal({ patient_id: 5, day: undefined, cursor: undefined });
    expect([...calls[0]!.url.searchParams.keys()].sort()).toEqual(["limit", "patient_id"]);
  });

  it("turns IsSuccess:false with HTTP 200 into an api error", async () => {
    const { fn } = fakeFetch(() =>
      json({ IsSuccess: false, Error: "Время уже занято", Data: null, Pagination: null }),
    );
    const error = await makeClient(fn)
      .createAppointment({
        branch_id: 1,
        master_id: 2,
        service_ids: "3",
        day: "2026-12-12",
        time_from: "10:00",
        country_id: 1,
        source: 1,
        cl_id: 9,
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MyDocError);
    expect((error as MyDocError).kind).toBe("api");
    expect(toAppError(error as MyDocError).code).toBe("SLOT_TAKEN");
  });

  it("rejects non-envelope bodies", async () => {
    const { fn } = fakeFetch(() => new Response("<html>oops</html>", { status: 200 }));
    await expect(makeClient(fn).branch(1)).rejects.toMatchObject({ kind: "bad_response" });
  });

  it("retries GET on 5xx but never retries POST /appointments", async () => {
    const get = fakeFetch((_c, i) => (i < 2 ? json({}, 502) : ok({ id: 1, name: "Центр" })));
    await expect(makeClient(get.fn).branch(1)).resolves.toMatchObject({ id: 1 });
    expect(get.calls).toHaveLength(3);

    const post = fakeFetch(() => json({}, 502));
    await expect(
      makeClient(post.fn).createAppointment({
        branch_id: 1,
        master_id: 2,
        service_ids: "3",
        day: "2026-12-12",
        time_from: "10:00",
        country_id: 1,
        source: 1,
        cl_id: 9,
      }),
    ).rejects.toMatchObject({ kind: "http", httpStatus: 502 });
    expect(post.calls).toHaveLength(1);
  });

  it("does not retry 4xx", async () => {
    const { fn, calls } = fakeFetch(() => json({ IsSuccess: false, Error: "Not found" }, 404));
    await expect(makeClient(fn).branch(99)).rejects.toMatchObject({ httpStatus: 404 });
    expect(calls).toHaveLength(1);
  });
});

describe("pagination", () => {
  it("walks offset pages", async () => {
    const { fn, calls } = fakeFetch((call) => {
      const page = Number(call.url.searchParams.get("page"));
      return ok([{ id: page }], { TotalCount: 3, Page: page, Limit: 1, TotalPages: 3 });
    });
    const res = await makeClient(fn).services({ limit: 1 });
    expect(res.items.map((s) => s.id)).toEqual([1, 2, 3]);
    expect(res.truncated).toBe(false);
    expect(calls).toHaveLength(3);
  });

  it("follows cursors and stops at HasMore=false", async () => {
    const { fn, calls } = fakeFetch((call) => {
      const cursor = call.url.searchParams.get("cursor");
      return cursor === null
        ? ok([{ id: 1 }], { Limit: 1, TotalCount: 2, NextCursor: "c2", HasMore: true })
        : ok([{ id: 2 }], { Limit: 1, TotalCount: 2, NextCursor: null, HasMore: false });
    });
    const res = await makeClient(fn).patients({ limit: 1 });
    expect(res.items.map((p) => p.id)).toEqual([1, 2]);
    expect(calls[1]!.url.searchParams.get("cursor")).toBe("c2");
  });

  it("marks the result as truncated at maxPages", async () => {
    const { fn } = fakeFetch(() =>
      ok([{ id: 1 }], { Limit: 1, TotalCount: 99, NextCursor: "next", HasMore: true }),
    );
    const res = await makeClient(fn).journal({}, { maxPages: 2 });
    expect(res.items).toHaveLength(2);
    expect(res.truncated).toBe(true);
  });
});

describe("per-clinic limiter", () => {
  it("keeps the minimum gap between request starts", async () => {
    const starts: number[] = [];
    const { fn } = fakeFetch(() => {
      starts.push(Date.now());
      return ok({ id: 1 });
    });
    const client = makeClient(fn, 60);
    await Promise.all([client.branch(1), client.branch(2), client.branch(3)]);
    expect(starts).toHaveLength(3);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(55);
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(55);
  });

  it("runs interactive requests before queued background ones", async () => {
    const order: string[] = [];
    const { fn } = fakeFetch(async (call, index) => {
      order.push(call.url.pathname.replace("/api", ""));
      // The first request is slow, so the other two wait in the queue together.
      if (index === 0) await new Promise((r) => setTimeout(r, 40));
      return ok(call.url.pathname.includes("journaldatalog") ? [] : { id: 1 });
    });
    const client = makeClient(fn, 10);
    const first = client.branch(1);
    const bg = client.journalDataLog({}, PRIORITY.background);
    const fg = client.bookingAvailability({ branch_id: 1, service_ids: "1", staff_id: 1 });
    await Promise.all([first, bg, fg]);
    expect(order).toEqual(["/branches/1", "/bookingavailability", "/journaldatalog"]);
  });
});

describe("error mapping", () => {
  it("matches known MyDoc texts", () => {
    expect(matchMyDocErrorText("Время уже занято")).toBe("SLOT_TAKEN");
    expect(matchMyDocErrorText("Нет подходящего окна")).toBe("NO_WINDOW");
    expect(matchMyDocErrorText("Пациент в чёрном списке")).toBe("PATIENT_BLACKLISTED");
    expect(matchMyDocErrorText("Нет доступа к онлайн-записи")).toBe("NO_ONLINE_ACCESS");
    expect(matchMyDocErrorText("Услуга недоступна у врача")).toBe("SERVICE_UNAVAILABLE");
    expect(matchMyDocErrorText("Запись отменена")).toBe("APPOINTMENT_CANCELLED");
    expect(matchMyDocErrorText("Lock wait timeout exceeded")).toBe("LOCK_TIMEOUT");
    expect(matchMyDocErrorText("cl_id не найден")).toBe("NOT_FOUND");
    expect(matchMyDocErrorText("Что-то новое")).toBeNull();
  });

  it("never turns MyDoc 401/403 into a user logout", () => {
    for (const status of [401, 403]) {
      const err = new MyDocError({ kind: "http", method: "GET", path: "/x", httpStatus: status });
      const app = toAppError(err);
      expect(app).toBeInstanceOf(AppError);
      expect(app.code).toBe("MYDOC_UNAVAILABLE");
    }
  });

  it("maps transport failures and overflow", () => {
    const mk = (kind: MyDocError["kind"]) =>
      toAppError(new MyDocError({ kind, method: "GET", path: "/x" }));
    expect(mk("timeout").code).toBe("MYDOC_UNAVAILABLE");
    expect(mk("queue_overflow").code).toBe("RATE_LIMITED");
    expect(mk("api").code).toBe("CONFLICT");
  });
});
