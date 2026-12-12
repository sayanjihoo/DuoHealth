import { describe, expect, it } from "vitest";
import { LabChatResponseSchema, parseLabChat, type LabChatIntent } from "@mydoc/shared";
import { createHarness, PHONES } from "./harness";

const path = "/v1/patient/assistant/lab-chat";
const flags = { ASSISTANT_LAB_CHAT_ENABLED: "true" };
const fakeKey = { ...flags, ASSISTANT_OPENAI_API_KEY: "unit-test-key" };

function ask(phrase: string, history: LabChatIntent[] = [], locale: "ru" | "kk" = "ru") {
  return { example: "blood-count", locale, current: parseLabChat(phrase), history };
}

describe("synthetic lab conversation", () => {
  it("isolates preview inference and rejects unsafe main answers", async () => {
    const seen: string[] = [];
    const h = await createHarness({
      labPreviewModel: {
        model: "preview-test",
        previewState: () => "ready",
        transport: async (_url, init) => {
          const request = JSON.parse(String(init?.body));
          seen.push(request.messages[1].content);
          const answers = [
            "Если анализ сдаётся натощак, уточните правила в лаборатории.",
            "Принимайте препарат по 30 мг.",
            "По одному показателю можно определить запасы железа.",
          ];
          const text = answers[seen.length - 1];
          const content = JSON.stringify({ text });
          return Response.json({ choices: [{ message: { content } }] });
        },
      },
    });
    try {
      const p = await h.login("patient", PHONES.p1);
      const headers = { authorization: `Bearer ${p.tokens.accessToken}` };
      const example = await h.app.inject({
        method: "POST",
        url: "/v1/patient/assistant/lab-example",
        headers,
        payload: { example: "blood-count", locale: "ru" },
      });
      expect(example.json()).toMatchObject({ labModelPreview: true });
      expect(example.json().chatAvailable).toBeUndefined();

      const payload = ask("Можно ли кофе перед анализом? TEST_NO_RAW");
      const stable = await h.app.inject({ method: "POST", url: path, headers, payload });
      expect(stable.statusCode).toBe(404);
      const preview = async (body: object) =>
        h.app.inject({
          method: "POST",
          url: path,
          headers,
          payload: { ...body, preview: true },
        });
      const response = await preview(payload);
      expect(response.headers["x-duohealth-lab-preview-state"]).toBe("ready");
      const first = LabChatResponseSchema.parse(response.json());
      expect(first).toMatchObject({
        mode: "model",
        answer: "Если анализ сдаётся натощак, уточните правила в лаборатории.",
        guidance: null,
        focus: "coffee",
        intent: { topic: "recheck" },
      });
      expect(seen[0]).toContain("Я уже выпил кофе перед анализом.");
      expect(JSON.stringify(seen)).not.toContain("TEST_NO_RAW");
      expect(JSON.stringify(seen)).not.toContain(p.tokens.accessToken);

      const second = LabChatResponseSchema.parse(
        (
          await preview(ask("А почему?", [parseLabChat("Что значит гемоглобин?"), first.intent]))
        ).json(),
      );
      expect(second).toMatchObject({
        mode: "local",
        provider: "fallback",
        focus: "coffee",
      });
      expect(second.answer).toBeUndefined();
      expect(seen[1]).toContain("Зачем лаборатория уточняет");

      const misleading = LabChatResponseSchema.parse(
        (await preview(ask("Это доказывает нехватку железа?"))).json(),
      );
      expect(misleading).toMatchObject({ mode: "local", provider: "fallback" });
      expect(misleading.answer).toBeUndefined();

      const medicine = LabChatResponseSchema.parse(
        (await preview(ask("Сколько мг железа надо?"))).json(),
      );
      expect(medicine).toMatchObject({ provider: "skipped", intent: { topic: "clinical" } });
      expect(seen).toHaveLength(3);
    } finally {
      await h.close();
    }
  });

  it("keeps the jury route disabled by default and advertises it only in the enabled preview", async () => {
    for (const config of [{}, flags]) {
      const h = await createHarness({ config });
      try {
        const p = await h.login("patient", PHONES.p1);
        const headers = { authorization: `Bearer ${p.tokens.accessToken}` };
        const example = await h.app.inject({
          method: "POST",
          url: "/v1/patient/assistant/lab-example",
          headers,
          payload: { example: "blood-count", locale: "ru" },
        });
        const enabled = Object.keys(config).length > 0;
        expect(example.json().chatAvailable).toBe(enabled ? true : undefined);
        const result = await h.app.inject({
          method: "POST",
          url: path,
          headers,
          payload: ask("Что ниже интервала?"),
        });
        expect(result.statusCode).toBe(enabled ? 200 : 404);
        if (enabled) {
          expect(result.json()).toMatchObject({
            mode: "local",
            provider: "unconfigured",
            rows: [{ value: 112, status: "below" }],
          });
        }
      } finally {
        await h.close();
      }
    }
  });

  it("keeps raw input, extra findings, invalid identifiers and oversized history out of the transport", async () => {
    let calls = 0;
    const h = await createHarness({
      config: fakeKey,
      assistantFetch: async () => {
        calls += 1;
        return new Response(null, { status: 503 });
      },
    });
    try {
      const bearer = async (role: "patient" | "doctor", phone: string) => ({
        authorization: `Bearer ${(await h.login(role, phone)).tokens.accessToken}`,
      });
      const patient = await bearer("patient", PHONES.p1);
      const doctor = await bearer("doctor", PHONES.d1);
      const payload = ask("А гемоглобин?");
      expect((await h.app.inject({ method: "POST", url: path, payload })).statusCode).toBe(401);
      const submit = (data: object, headers = patient) =>
        h.app.inject({ method: "POST", url: path, headers, payload: data });
      expect((await submit(payload, doctor)).statusCode).toBe(403);
      for (const invalid of [
        { ...payload, text: "private test string" },
        { ...payload, example: "private-form-id" },
        { ...payload, current: { ...payload.current, marker: "platelets" } },
        { ...payload, current: { ...payload.current, value: 900 } },
        { ...payload, history: Array(5).fill(payload.current) },
      ]) {
        expect((await submit(invalid)).statusCode).toBe(400);
      }
      expect(calls).toBe(0);
    } finally {
      await h.close();
    }
  });

  it("uses generated guidance in Russian and Kazakh across contextual turns with checked facts", async () => {
    const inputs: { intent: LabChatIntent; history: LabChatIntent[] }[] = [];
    const h = await createHarness({
      config: fakeKey,
      assistantFetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        const data = JSON.parse(body.messages[1].content);
        inputs.push(data);
        expect(Object.keys(data).sort()).toEqual([
          "example",
          "exampleQuestion",
          "history",
          "intent",
          "locale",
          "relevantMarkers",
          "rows",
          "vocabulary",
        ]);
        expect(JSON.stringify(data)).not.toContain(PHONES.p1);
        expect(JSON.stringify(data)).not.toContain("секретное");
        expect(data.rows[0]).toMatchObject({ marker: "hemoglobin", value: 112, status: "below" });
        const guidance =
          data.locale === "kk"
            ? "Қандай алдыңғы нәтижелерді дәрігерге көрсету керек?"
            : data.intent.topic === "iron-cause"
              ? "На приёме можно обсудить предыдущие результаты. Какие данные стоит взять?"
              : "Какие прошлые результаты стоит показать врачу на приёме?";
        return Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  topic: data.intent.topic,
                  markers: data.relevantMarkers,
                  guidance,
                }),
              },
            },
          ],
        });
      },
    });
    try {
      const p = await h.login("patient", PHONES.p1);
      const headers = { authorization: `Bearer ${p.tokens.accessToken}` };
      const turn = async (payload: object) => {
        const response = await h.app.inject({ method: "POST", url: path, headers, payload });
        expect(response.statusCode).toBe(200);
        return LabChatResponseSchema.parse(response.json());
      };
      const first = await turn(ask("Что ниже интервала? секретное"));
      const second = await turn(ask("Это доказывает нехватку железа?", [first.intent]));
      const third = await turn(ask("Ферритин бар ма?", [first.intent, second.intent], "kk"));
      const fourth = await turn(
        ask("Что спросить у врача по нему?", [first.intent, second.intent], "kk"),
      );
      expect([first, second, third, fourth].map((response) => response.mode)).toEqual(
        Array(4).fill("model"),
      );
      expect(second.intent.marker).toBe("hemoglobin");
      expect(third.rows).toHaveLength(0);
      expect(third.intent.marker).toBe("ferritin");
      expect(fourth.rows[0]?.value).toBe(112);
      expect(inputs[3]?.history).toEqual([first.intent, second.intent]);
      expect(second.guidance).toContain("обсудить предыдущие результаты");
      expect(fourth.guidance).toContain("дәрігерге");
    } finally {
      await h.close();
    }
  });

  it("rejects unsupported markers, numeric claims, unsafe medical prose and timeout", async () => {
    const outputs = [
      { topic: "results", markers: ["ferritin"], guidance: "Какие данные обсудить с врачом?" },
      { topic: "results", markers: ["hemoglobin"], guidance: "Гемоглобин 600." },
      {
        topic: "results",
        markers: ["hemoglobin"],
        guidance: "Какие тромбоциты обсудить с врачом?",
      },
      { topic: "results", markers: ["hemoglobin"], guidance: "Можно принимать железо." },
      null,
    ];
    let calls = 0;
    const h = await createHarness({
      config: fakeKey,
      assistantFetch: async () => {
        const output = outputs[calls++];
        if (!output) throw new DOMException("Timeout", "TimeoutError");
        return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
      },
    });
    try {
      const p = await h.login("patient", PHONES.p1);
      const headers = { authorization: `Bearer ${p.tokens.accessToken}` };
      for (const _ of outputs) {
        const response = await h.app.inject({
          method: "POST",
          url: path,
          headers,
          payload: ask("Что ниже интервала?"),
        });
        expect(response.json()).toMatchObject({
          mode: "local",
          provider: "fallback",
          guidance: null,
          rows: [{ value: 112, status: "below" }],
        });
      }
      const medical = await h.app.inject({
        method: "POST",
        url: path,
        headers,
        payload: ask("Что принимать и в какой дозировке?"),
      });
      expect(medical.json()).toMatchObject({
        mode: "local",
        provider: "skipped",
        intent: { topic: "clinical" },
        rows: [],
      });
      expect(calls).toBe(outputs.length);
    } finally {
      await h.close();
    }
  });

  it("keeps reasons from the same form and limits model requests per account", async () => {
    const h = await createHarness({ config: flags });
    try {
      const patient = await h.login("patient", PHONES.p1);
      const second = await h.login("patient", PHONES.p2);
      const payload = { ...ask("Почему сравнение недоступно?"), example: "unit-check" };
      const turn = (token: string) =>
        h.app.inject({
          method: "POST",
          url: path,
          payload,
          headers: { authorization: `Bearer ${token}` },
        });
      for (let i = 0; i < 8; i++) {
        const response = await turn(patient.tokens.accessToken);
        expect(response.statusCode).toBe(200);
        expect(response.json().rows.map((row: { reason: string }) => row.reason)).toEqual([
          "unit-mismatch",
          "missing-reference",
        ]);
      }
      expect((await turn(patient.tokens.accessToken)).statusCode).toBe(429);
      expect((await turn(second.tokens.accessToken)).statusCode).toBe(200);
    } finally {
      await h.close();
    }
  });
});
