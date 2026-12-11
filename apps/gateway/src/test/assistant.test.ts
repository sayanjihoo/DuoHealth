import { describe, expect, it } from "vitest";
import { LabExampleResponseSchema } from "@mydoc/shared";
import { compareLabRow } from "../assistant/examples";
import { createHarness, PHONES } from "./harness";

describe("patient assistant", () => {
  it("compares only in matching units and includes both reference endpoints", () => {
    const row = {
      marker: "hemoglobin" as const,
      value: 120,
      unit: "g/L",
      reference: { min: 120, max: 150, unit: "g/L" },
    };
    expect(compareLabRow(row)).toEqual({ status: "within", reason: null });
    expect(compareLabRow({ ...row, value: 150 }).status).toBe("within");
    expect(compareLabRow({ ...row, value: 151 }).status).toBe("above");
    expect(compareLabRow({ ...row, value: 119 }).status).toBe("below");
    expect(compareLabRow({ ...row, unit: "g/dL" })).toEqual({
      status: "unavailable",
      reason: "unit-mismatch",
    });
    expect(compareLabRow({ ...row, reference: null })).toEqual({
      status: "unavailable",
      reason: "missing-reference",
    });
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

  it("uses editorial choices without allowing changed numbers, statuses or recommendations", async () => {
    const editorial = {
      explanations: [
        { marker: "hemoglobin", wording: "short" },
        { marker: "leukocytes", wording: "context" },
      ],
      questions: ["context", "previous"],
    };
    const responses = [
      {
        specialty: "cardiology",
        branch: "center",
        period: "week",
        after: "18:00",
        doctor: "not in the catalog",
      },
      { specialty: "cardiology", branch: "center", period: "week", after: "18:00" },
      editorial,
      { ...editorial, value: 150, status: "within", advice: "fictional unsafe recommendation" },
      { ...editorial, questions: ["repeat", "previous"] },
      null,
    ];
    let calls = 0;
    const h = await createHarness({
      config: { ASSISTANT_OPENAI_API_KEY: "unit-test-key" },
      assistantFetch: async (_url, init) => {
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        const value = responses[calls++];
        if (value === null) throw new DOMException("Timeout", "TimeoutError");
        return Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
      },
    });
    try {
      const patient = await h.login("patient", PHONES.p1);
      const headers = { authorization: `Bearer ${patient.tokens.accessToken}` };
      const request = (path: string, example: string) =>
        h.app.inject({
          method: "POST",
          url: `/v1/patient/assistant/${path}`,
          headers,
          payload: { example, locale: "kk" },
        });
      for (let index = 0; index < 2; index++) {
        const booking = await request("booking-example", "cardiology");
        expect(booking.json()).toMatchObject({ mode: "local", intent: { after: "09:00" } });
      }
      const safe = (await request("lab-example", "blood-count")).json();
      expect(safe).toMatchObject({
        mode: "model",
        questions: ["context", "previous"],
        rows: [
          { value: 112, status: "below", wording: "short", reason: null },
          { status: "within" },
        ],
      });
      const tampered = (await request("lab-example", "blood-count")).json();
      expect(tampered).toMatchObject({
        mode: "local",
        rows: [{ value: 112, status: "below", wording: "context" }, { status: "within" }],
      });
      expect(JSON.stringify(tampered)).not.toContain("fictional unsafe recommendation");
      const mismatch = (await request("lab-example", "unit-check")).json();
      expect(mismatch).toMatchObject({
        mode: "local",
        questions: ["units", "context"],
        rows: [
          { status: "unavailable", reason: "unit-mismatch" },
          { status: "unavailable", reason: "missing-reference" },
        ],
      });
      expect((await request("lab-example", "iron-panel")).json()).toMatchObject({ mode: "local" });
      expect(calls).toBe(responses.length);
    } finally {
      await h.close();
    }
  });
});
