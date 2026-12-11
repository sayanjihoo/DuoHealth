import type { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  BookingExampleIntentSchema,
  BookingExampleRequestSchema,
  BookingExampleResponseSchema,
  LabExampleRequestSchema,
  LabExampleResponseSchema,
} from "@mydoc/shared";
import { bookingExamples, checkedLabExample, LabEditorialSchema } from "../assistant/examples";
import { exampleCompletion, type AssistantModelConfig } from "../assistant/model";
import { requireRole } from "../http/context";

export function registerAssistantRoutes(
  app: FastifyInstance,
  model: AssistantModelConfig | undefined,
  fetchModel?: typeof fetch,
): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const rateLimit = { max: 12, timeWindow: "1 minute" };
  const security = [{ bearerAuth: [] }];

  r.post(
    "/v1/patient/assistant/booking-example",
    {
      config: { rateLimit },
      schema: {
        security,
        body: BookingExampleRequestSchema,
        response: { 200: BookingExampleResponseSchema },
      },
    },
    async (req) => {
      requireRole(req, "patient");
      const example = bookingExamples[req.body.example];
      const intent = await exampleCompletion(
        model,
        BookingExampleIntentSchema,
        "Return JSON only: specialty cardiology or therapy, branch center, period week, after HH:MM. Parse the booking request.",
        { request: example[req.body.locale] },
        fetchModel,
      );
      // Do not accept a fabricated filter even when the model output is structurally valid.
      if (
        intent &&
        intent.specialty === example.intent.specialty &&
        intent.after === example.intent.after
      ) {
        return { mode: "model" as const, intent };
      }
      return { mode: "local" as const, intent: example.intent };
    },
  );

  r.post(
    "/v1/patient/assistant/lab-example",
    {
      config: { rateLimit },
      schema: {
        security,
        body: LabExampleRequestSchema,
        response: { 200: LabExampleResponseSchema },
      },
    },
    async (req): Promise<z.infer<typeof LabExampleResponseSchema>> => {
      requireRole(req, "patient");
      const rows = checkedLabExample(req.body.example);
      const editorial = await exampleCompletion(
        model,
        LabEditorialSchema,
        "Return JSON only. Choose explanations [{marker,wording}] for both synthetic markers, with wording short or context. Choose 2 or 3 distinct question IDs from context, repeat, previous, units. Choose units when comparison is unavailable. Never add clinical advice.",
        { locale: req.body.locale, rows },
        fetchModel,
      );
      const choices = editorial?.explanations;
      const valid =
        choices &&
        rows.every((row) => choices.some((choice) => choice.marker === row.marker)) &&
        (!rows.some((row) => row.status === "unavailable") ||
          editorial.questions.includes("units"));
      return {
        mode: valid ? ("model" as const) : ("local" as const),
        rows: rows.map((row) => ({
          ...row,
          wording:
            (valid && choices.find((choice) => choice.marker === row.marker)?.wording) ||
            (row.status === "within" ? ("short" as const) : ("context" as const)),
        })),
        questions: valid
          ? editorial.questions
          : rows.some((row) => row.status === "unavailable")
            ? ["units", "context"]
            : ["context", "previous", "repeat"],
      };
    },
  );
}
