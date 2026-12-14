import { describe, expect, it } from "vitest";
import { buildMockApp } from "@mydoc/mock-mydoc";
import { createInjectFetch } from "@mydoc/mock-mydoc/testing";
import { createClinicLimiter, MyDocClient, MyDocError } from "@mydoc/mydoc-client";
import { readOnlyFetch, ReadOnlyViolation, verifyMyDoc } from "../verify/mydocReadOnly";

const TOKEN = "verify-token-alpha";
const BASE = "http://mock.test/api";

function mock() {
  const app = buildMockApp({
    tokens: { alpha: TOKEN, beta: "verify-token-beta" },
    publicBaseUrl: "http://mock.test",
  });
  return { app, fetch: createInjectFetch(app) };
}

async function samplePatientId(fetchImpl: typeof fetch): Promise<number> {
  const raw = new MyDocClient({
    baseUrl: BASE,
    token: TOKEN,
    clinicId: "t",
    limiter: createClinicLimiter({ minTimeMs: 0 }),
    fetch: fetchImpl,
  });
  const journal = await raw.journal({ limit: 50 }, { maxPages: 1 });
  return journal.items[0]!.patient_id;
}

describe("read-only MyDoc verifier", () => {
  it("checks both branches, their doctors, specialties and windows without writing", async () => {
    const { app, fetch } = mock();
    let writes = 0;
    const counting = (async (input: string | URL | Request, init?: RequestInit) => {
      if ((init?.method ?? "GET") !== "GET") writes += 1;
      return fetch(input, init);
    }) as typeof fetch;

    const report = await verifyMyDoc({
      baseUrl: BASE,
      token: TOKEN,
      minTimeMs: 0,
      includeCatalogNames: true,
      fetch: counting,
    });

    expect(writes).toBe(0);
    expect(report.writes).toBe(false);
    expect(report.refusedWrites).toBe(0);
    // A mock is never reported as live MyDoc.
    expect(report.evidence).toBe("NON_PRODUCTION_TARGET");
    expect(report.branches).toHaveLength(2);
    for (const branch of report.branches) {
      expect(branch.counts.onlineServices).toBeGreaterThan(0);
      expect(branch.counts.bookableDoctors).toBeGreaterThan(0);
      expect(branch.catalog?.doctors.every((d) => d.serviceIds.length > 0)).toBe(true);
      const byId = Object.fromEntries(branch.checks.map((c) => [c.id, c.status]));
      expect(byId["doctors.branch"]).toBe("PASS");
      expect(byId["services.branch"]).toBe("PASS");
      expect(byId["availability.current"]).toBe("PASS");
    }
    expect(report.summary.fail).toBe(0);
    expect(JSON.stringify(report)).not.toContain(TOKEN);
    await app.close();
  });

  it("fails the acceptance check when only one branch is verified", async () => {
    const { app, fetch } = mock();
    const report = await verifyMyDoc({
      baseUrl: BASE,
      token: TOKEN,
      branchIds: [101],
      minTimeMs: 0,
      fetch,
    });
    const acceptance = report.branches[0]!.checks.find((c) => c.id === "acceptance.two-branches");
    expect(acceptance?.status).toBe("FAIL");
    expect(report.branches[0]!.catalog).toBeUndefined();
    await app.close();
  });

  it("reports a branch the token does not open as a failure", async () => {
    const { app, fetch } = mock();
    const report = await verifyMyDoc({
      baseUrl: BASE,
      token: TOKEN,
      branchIds: [101, 999_999],
      minTimeMs: 0,
      fetch,
    });
    const missing = report.branches.find((b) => b.branchId === 999_999)!;
    expect(missing.checks.find((c) => c.id === "branch.exists")?.status).toBe("FAIL");
    expect(report.summary.fail).toBeGreaterThan(0);
    await app.close();
  });

  it("verifies an approved record's history belongs to that patient and prints no personal data", async () => {
    const { app, fetch } = mock();
    const patientId = await samplePatientId(fetch);
    const report = await verifyMyDoc({
      baseUrl: BASE,
      token: TOKEN,
      patientId,
      minTimeMs: 0,
      fetch,
    });
    const patient = report.patient!;
    expect(patient.found).toBe(true);
    expect(patient.visits.total).toBeGreaterThan(0);
    const byId = Object.fromEntries(patient.checks.map((c) => [c.id, c.status]));
    expect(byId["visits.isolation"]).toBe("PASS");
    expect(byId["protocols.isolation"]).toBe("PASS");
    const text = JSON.stringify(patient);
    expect(text).not.toMatch(/fio|iin|phone|"name"/i);
    expect(text).not.toContain(`"${patientId}"`);
    await app.close();
  });

  it("flags a visit of another patient returned for the approved record", async () => {
    const { app, fetch } = mock();
    const patientId = await samplePatientId(fetch);
    // A broken upstream that ignores the patient filter must be caught, not displayed.
    const leaky = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/journal")) url.searchParams.delete("patient_id");
      return fetch(url.toString(), init);
    }) as typeof fetch;
    const report = await verifyMyDoc({
      baseUrl: BASE,
      token: TOKEN,
      branchIds: [101, 102],
      patientId,
      minTimeMs: 0,
      fetch: leaky,
    });
    const isolation = report.patient!.checks.find((c) => c.id === "visits.isolation");
    expect(isolation?.status).toBe("FAIL");
    await app.close();
  });

  it("refuses every non-GET request at the transport", async () => {
    const guard = readOnlyFetch((async () => new Response("{}")) as unknown as typeof fetch);
    const client = new MyDocClient({
      baseUrl: BASE,
      token: TOKEN,
      clinicId: "t",
      limiter: createClinicLimiter({ minTimeMs: 0 }),
      fetch: guard.fetch,
      retryDelayMs: () => 0,
    });
    const refusal = (promise: Promise<unknown>) =>
      promise.then(
        () => null,
        (error: unknown) => (error instanceof MyDocError ? error.cause : error),
      );
    expect(
      await refusal(
        client.createAppointment({
          branch_id: 101,
          master_id: 1,
          service_ids: "1",
          day: "2026-12-20",
          time_from: "10:00",
          country_id: 1,
          source: 1,
          cl_id: 1,
        }),
      ),
    ).toBeInstanceOf(ReadOnlyViolation);
    expect(await refusal(client.cancelAppointment(1, { branch_id: 101 }))).toBeInstanceOf(
      ReadOnlyViolation,
    );
    expect(await refusal(client.rescheduleAppointment(1, { day: "2026-12-21" }))).toBeInstanceOf(
      ReadOnlyViolation,
    );
    // Nothing reached the network; DELETE is retried as idempotent and refused each time.
    expect(guard.stats.requests).toBe(0);
    expect(guard.stats.refused).toBeGreaterThanOrEqual(3);
  });
});
