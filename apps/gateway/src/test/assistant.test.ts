import { describe, expect, it } from "vitest";
import { LabExampleResponseSchema } from "@mydoc/shared";
import { referenceStatus } from "../assistant/examples";
import { createHarness, PHONES } from "./harness";

describe("patient assistant", () => {
  it("compares only in matching units and includes both reference endpoints", () => {
    const row = {
      marker: "hemoglobin" as const,
      value: 120,
      unit: "g/L",
      reference: { min: 120, max: 150, unit: "g/L" },
    };
    expect(referenceStatus(row)).toBe("within");
    expect(referenceStatus({ ...row, value: 150 })).toBe("within");
    expect(referenceStatus({ ...row, value: 151 })).toBe("above");
    expect(referenceStatus({ ...row, value: 119 })).toBe("below");
    expect(referenceStatus({ ...row, unit: "g/dL" })).toBe("unavailable");
    expect(referenceStatus({ ...row, reference: null })).toBe("unavailable");
  });

  it("admits only a patient session and only known examples", async () => {
    const h = await createHarness();
    try {
      const path = "/v1/patient/assistant/lab-example";
      const payload = { example: "unit-check", locale: "kk" };
      expect((await h.app.inject({ method: "POST", url: path, payload })).statusCode).toBe(401);
      const doctor = await h.login("doctor", PHONES.d1);
      expect(
        (
          await h.app.inject({
            method: "POST",
            url: path,
            payload,
            headers: {
              authorization: `Bearer ${doctor.tokens.accessToken}`,
            },
          })
        ).statusCode,
      ).toBe(403);
      const patient = await h.login("patient", PHONES.p1);
      const headers = { authorization: `Bearer ${patient.tokens.accessToken}` };
      expect(
        (
          await h.app.inject({
            method: "POST",
            url: path,
            headers,
            payload: { ...payload, values: [12] },
          })
        ).statusCode,
      ).toBe(400);
      const res = await h.app.inject({ method: "POST", url: path, headers, payload });
      expect(res.statusCode).toBe(200);
      const body = LabExampleResponseSchema.parse(res.json());
      expect(body.mode).toBe("local");
      expect(body.rows.map((row) => row.status)).toEqual(["unavailable", "unavailable"]);
      expect(body.questions).toContain("units");
    } finally {
      await h.close();
    }
  });

  it("sends fixed synthetic inputs, validates model output and falls back after provider failure", async () => {
    const bodies: string[] = [];
    const h = await createHarness({
      config: { ASSISTANT_OPENAI_API_KEY: "unit-test-key" },
      assistantFetch: async (_url, init) => {
        bodies.push(String(init?.body));
        if (bodies.length > 1) return new Response(null, { status: 503 });
        const content = JSON.stringify({
          specialty: "cardiology",
          branch: "center",
          period: "week",
          after: "09:00",
        });
        return Response.json({ choices: [{ message: { content } }] });
      },
    });
    try {
      const patient = await h.login("patient", PHONES.p1);
      const headers = { authorization: `Bearer ${patient.tokens.accessToken}` };
      const request = (path: string, payload: object) =>
        h.app.inject({ method: "POST", url: `/v1/patient/assistant/${path}`, headers, payload });
      expect(
        (
          await request("booking-example", {
            example: "cardiology",
            locale: "ru",
            query: "private metadata",
          })
        ).statusCode,
      ).toBe(400);
      expect(bodies).toHaveLength(0);
      const booking = await request("booking-example", { example: "cardiology", locale: "ru" });
      expect(booking.json()).toMatchObject({ mode: "model", intent: { after: "09:00" } });
      expect(bodies[0]).toContain("Нужен кардиолог");
      expect(bodies[0]).not.toContain(PHONES.p1);

      const lab = await request("lab-example", { example: "blood-count", locale: "ru" });
      expect(lab.statusCode).toBe(200);
      expect(lab.json()).toMatchObject({
        mode: "local",
        rows: [{ status: "below" }, { status: "within" }],
      });
      expect(bodies[1]).toContain("hemoglobin");
    } finally {
      await h.close();
    }
  });
});
