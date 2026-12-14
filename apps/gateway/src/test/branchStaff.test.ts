import { afterEach, describe, expect, it } from "vitest";
import { BranchStaffResponseSchema } from "@mydoc/shared";
import { createHarness } from "./harness";

let h: Awaited<ReturnType<typeof createHarness>> | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const url = (branchId: number, clinic = "alpha") =>
  `/v1/public/clinics/${clinic}/specialists?branchId=${branchId}`;

/** Counts MyDoc reads by path so tests can see what the gateway asked for. */
function counting() {
  const calls: string[] = [];
  return {
    calls,
    wrap: (f: typeof fetch) =>
      (async (input: string | URL | Request, init?: RequestInit) => {
        calls.push(new URL(String(input)).pathname.replace(/^\/api/, ""));
        return f(input, init);
      }) as typeof fetch,
  };
}

describe("specialists of a branch (public catalog)", () => {
  it("groups the doctors MyDoc offers in the branch by their registered position", async () => {
    h = await createHarness();
    const res = await h.app.inject({ method: "GET", url: url(101) });
    expect(res.statusCode).toBe(200);
    const body = BranchStaffResponseSchema.parse(res.json());
    // The synthetic clinic says so — never presented as MyDoc.
    expect(body.source).toBe("mock");
    expect(body.complete).toBe(true);
    expect(Number.isNaN(Date.parse(body.fetchedAt))).toBe(false);

    const names = body.specialties.map((s) => s.name);
    expect(names).toEqual(["Врач УЗИ", "Кардиолог", "Терапевт"]);
    const doctors = body.specialties.flatMap((s) => s.doctors);
    expect(new Set(doctors.map((d) => d.id)).size).toBe(doctors.length);
    // Every doctor came with at least one service of this branch.
    for (const d of doctors) expect(d.services.length).toBeGreaterThan(0);
    const therapist = body.specialties.find((s) => s.name === "Терапевт")!.doctors[0]!;
    expect(therapist.services.map((s) => s.name)).toEqual(["Консультация терапевта", "ЭКГ"]);
  });

  it("matches the booking wizard: each listed service offers that doctor", async () => {
    h = await createHarness();
    const body = BranchStaffResponseSchema.parse(
      (await h.app.inject({ method: "GET", url: url(102) })).json(),
    );
    for (const doctor of body.specialties.flatMap((s) => s.doctors)) {
      for (const service of doctor.services) {
        const res = await h.app.inject({
          method: "GET",
          url: `/v1/public/clinics/alpha/doctors?branchId=102&serviceIds=${service.id}`,
        });
        const ids = (res.json() as { doctors: { id: number }[] }).doctors.map((d) => d.id);
        expect(ids).toContain(doctor.id);
      }
    }
  });

  it("refuses a branch the clinic does not have without reading the catalog", async () => {
    const c = counting();
    h = await createHarness({ wrapFetch: c.wrap });
    await h.app.inject({ method: "GET", url: url(101) }); // warm registry branches
    c.calls.length = 0;
    const res = await h.app.inject({ method: "GET", url: url(999) });
    expect(res.statusCode).toBe(404);
    expect(c.calls.filter((p) => p.startsWith("/booking"))).toEqual([]);
  });

  it("serves a cached snapshot with its original time instead of re-reading MyDoc", async () => {
    const c = counting();
    let clock = Date.parse("2026-12-14T09:00:00Z");
    h = await createHarness({ wrapFetch: c.wrap, now: () => clock });
    const first = BranchStaffResponseSchema.parse(
      (await h.app.inject({ method: "GET", url: url(101) })).json(),
    );
    const reads = c.calls.length;
    clock += 5 * 60_000;
    const second = BranchStaffResponseSchema.parse(
      (await h.app.inject({ method: "GET", url: url(101) })).json(),
    );
    expect(c.calls.length).toBe(reads);
    // The age is honest: the app sees when MyDoc was read, not when it asked.
    expect(second.fetchedAt).toBe(first.fetchedAt);
  });

  it("marks the list incomplete when MyDoc fails for a service and does not keep it", async () => {
    let failStaff = true;
    h = await createHarness({
      wrapFetch: (f) =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          if (failStaff && new URL(String(input)).pathname.endsWith("/bookingstaff")) {
            // MyDoc's documented failure shape (HTTP 200, IsSuccess false): not retried.
            return new Response(
              JSON.stringify({
                IsSuccess: false,
                Error: "test failure",
                Data: null,
                Pagination: null,
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          return f(input, init);
        }) as typeof fetch,
    });
    const broken = BranchStaffResponseSchema.parse(
      (await h.app.inject({ method: "GET", url: url(101) })).json(),
    );
    expect(broken.complete).toBe(false);
    expect(broken.specialties).toEqual([]);
    failStaff = false;
    const repaired = BranchStaffResponseSchema.parse(
      (await h.app.inject({ method: "GET", url: url(101) })).json(),
    );
    expect(repaired.complete).toBe(true);
    expect(repaired.specialties.length).toBeGreaterThan(0);
  });

  it("is not offered for a clinic without booking", async () => {
    h = await createHarness();
    const res = await h.app.inject({ method: "GET", url: url(101, "nope") });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
  });
});
