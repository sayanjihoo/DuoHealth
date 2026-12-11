import { describe, expect, it } from "vitest";
import { ApiErrorSchema, ClinicsResponseSchema } from "@mydoc/shared";
import { createHarness, PHONES, TEST_TOKENS } from "./harness";

function isBetaBranches(input: string | URL | Request, init?: RequestInit) {
  return (
    new URL(String(input)).pathname.endsWith("/branches") &&
    new Headers(init?.headers).get("authorization") === TEST_TOKENS.beta
  );
}

describe("clinic lists during a MyDoc outage", () => {
  it("keeps healthy clinics visible and counts only unavailable clinics the user can access", async () => {
    const env = await createHarness({
      wrapFetch: (fetch) => (input, init) =>
        isBetaBranches(input, init)
          ? Promise.resolve(new Response(null, { status: 403 }))
          : fetch(input, init),
    });
    try {
      const patient = await env.login("patient", PHONES.p2);
      const doctorA = await env.login("doctor", PHONES.d1);
      const doctorB = await env.login("doctor", PHONES.d3);
      const doctorMemberships = await env.deps.storage.memberships.listByUser(
        doctorA.me.userId,
        "doctor",
      );
      await env.deps.storage.memberships.replaceForRole(
        doctorA.me.userId,
        "doctor",
        doctorMemberships.map((membership) => ({ ...membership, branchIds: [101] })),
      );
      const [guest, booking, records, doctorClinics, allUnavailable] = await Promise.all([
        env.app.inject({ url: "/v1/public/clinics" }),
        env.get("/v1/clinics?purpose=booking", patient.tokens.accessToken),
        env.get("/v1/clinics?purpose=records", patient.tokens.accessToken),
        env.get("/v1/clinics?purpose=booking", doctorA.tokens.accessToken),
        env.get("/v1/clinics", doctorB.tokens.accessToken),
      ]);

      for (const response of [guest, booking]) {
        expect(response.statusCode).toBe(200);
        const list = ClinicsResponseSchema.parse(response.json());
        expect(list.clinics.map((clinic) => clinic.id)).toEqual(["alpha"]);
        expect(list.unavailableCount).toBe(1);
      }
      for (const response of [records, doctorClinics]) {
        expect(response.statusCode).toBe(200);
        const list = ClinicsResponseSchema.parse(response.json());
        expect(list.clinics.map((clinic) => clinic.id)).toEqual(["alpha"]);
        expect(list.unavailableCount).toBeUndefined();
      }
      const doctor = ClinicsResponseSchema.parse(doctorClinics.json());
      expect(doctor.clinics[0]?.branches.map((branch) => branch.id)).toEqual([101]);
      expect(allUnavailable.statusCode).toBe(502);
      expect(ApiErrorSchema.parse(allUnavailable.json()).error.code).toBe("MYDOC_UNAVAILABLE");
    } finally {
      await env.close();
    }
  });

  it("returns a partial list before a stalled subscriber replies and includes it after recovery", async () => {
    let resume: () => void;
    const stalled = new Promise<void>((resolve) => {
      resume = resolve;
    });
    let betaRequests = 0;
    const env = await createHarness({
      wrapFetch: (fetch) => async (input, init) => {
        if (isBetaBranches(input, init)) {
          betaRequests += 1;
          await stalled;
        }
        return fetch(input, init);
      },
    });
    try {
      const [first, second] = await Promise.all([
        env.app.inject({ url: "/v1/public/clinics" }),
        env.app.inject({ url: "/v1/public/clinics" }),
      ]);
      for (const response of [first, second]) {
        expect(response.statusCode).toBe(200);
        expect(ClinicsResponseSchema.parse(response.json())).toMatchObject({
          clinics: [{ id: "alpha" }],
          unavailableCount: 1,
        });
      }
      expect(betaRequests).toBe(1);

      resume!();
      const recovered = await env.app.inject({ url: "/v1/public/clinics" });
      const list = ClinicsResponseSchema.parse(recovered.json());
      expect(list.clinics.map((clinic) => clinic.id)).toEqual(["alpha", "beta"]);
      expect(list.unavailableCount).toBeUndefined();
      expect(betaRequests).toBe(1);
    } finally {
      resume!();
      await env.close();
    }
  }, 12_000);
});
