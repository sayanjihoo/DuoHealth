import type { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  AppError,
  BookingExampleIntentSchema,
  BookingExampleRequestSchema,
  BookingExampleResponseSchema,
  LabChatRequestSchema,
  LabChatResponseSchema,
  LabExampleRequestSchema,
  LabExampleResponseSchema,
  InfinitySampleRequestSchema,
  InfinitySampleResponseSchema,
  isExpectedInfinityIntent,
} from "@mydoc/shared";
import { bookingExamples, checkedLabExample, LabEditorialSchema } from "../assistant/examples";
import { labChat } from "../assistant/labChat";
import { infinityChoice, InfinityChoiceSchema } from "../assistant/infinity";
import { exampleCompletion, type AssistantModelConfig } from "../assistant/model";
import { requireRole } from "../http/context";

export function registerAssistantRoutes(
  app: FastifyInstance,
  {
    labChatEnabled,
    infinityDemo,
    model,
    previewModel,
    fetchModel,
  }: {
    labChatEnabled: boolean;
    infinityDemo: boolean;
    model: AssistantModelConfig | undefined;
    previewModel: AssistantModelConfig | undefined;
    fetchModel: typeof fetch | undefined;
  },
): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const rateLimit = { max: 12, timeWindow: "1 minute" };
  const security = [{ bearerAuth: [] }];

  r.post(
    "/v1/patient/assistant/infinity-intent",
    {
      config: { rateLimit },
      schema: {
        security,
        body: InfinitySampleRequestSchema,
        response: { 200: InfinitySampleResponseSchema },
      },
    },
    async (req) => {
      requireRole(req, "patient");
      if (!infinityDemo) throw new AppError("FORBIDDEN", "Доступно только в демо.");
      const sample = infinityChoice(req.body);
      const inferred = await exampleCompletion(
        previewModel ?? model,
        InfinityChoiceSchema,
        'Select the choice A or B matching the query. Reply only as JSON {"choice":"A"} or {"choice":"B"}.',
        sample.prompt,
        fetchModel,
      );
      if (inferred) {
        const selected = sample.choices[inferred.choice];
        if (isExpectedInfinityIntent(selected, sample.expected)) {
          return { mode: "model" as const, intent: selected };
        }
      }
      return { mode: "local" as const, intent: sample.expected };
    },
  );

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
        "Parse this fixed synthetic booking example. Return only JSON with specialty (cardiology or therapy), branch (center), period (week), and after (24-hour HH:MM). Preserve the stated specialty and clock time. Never suggest appointments or add other fields.",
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
      const differentUnits = rows.some((row) => row.reason === "unit-mismatch");
      const lacksComparison = rows.some(
        (row) => row.reason !== null && row.reason !== "unit-mismatch",
      );
      const editorial = await exampleCompletion(
        model,
        LabEditorialSchema,
        "Use the authoritative comparisons in these synthetic rows. Return only JSON: explanations [{marker,wording}] for both supplied markers exactly once, with wording short or context. Choose 2 or 3 distinct question IDs from context, repeat, previous, units. Include units exactly when a row has reason unit-mismatch. Include context for every other unavailable comparison. Do not return measurements, statuses, medical advice or prose.",
        { locale: req.body.locale, rows },
        fetchModel,
      );
      const choices = editorial?.explanations;
      const valid =
        choices &&
        rows.every((row) => choices.some((choice) => choice.marker === row.marker)) &&
        editorial.questions.includes("units") === differentUnits &&
        (!lacksComparison || editorial.questions.includes("context"));
      return {
        mode: valid ? ("model" as const) : ("local" as const),
        ...(labChatEnabled ? { chatAvailable: true as const } : {}),
        ...(previewModel ? { labModelPreview: true as const } : {}),
        rows: rows.map((row) => ({
          ...row,
          wording:
            (valid && choices.find((choice) => choice.marker === row.marker)?.wording) ||
            (row.status === "within" ? ("short" as const) : ("context" as const)),
        })),
        questions: valid
          ? editorial.questions
          : differentUnits
            ? ["units", "context"]
            : ["context", "previous", "repeat"],
      };
    },
  );

  r.post(
    "/v1/patient/assistant/lab-chat",
    {
      bodyLimit: 2048,
      config: {
        rateLimit: {
          max: 8,
          timeWindow: "1 minute",
          keyGenerator: (req) => req.auth?.user.id ?? req.ip,
        },
      },
      schema: {
        security,
        body: LabChatRequestSchema,
        response: { 200: LabChatResponseSchema },
      },
    },
    async (req, reply) => {
      requireRole(req, "patient");
      if (req.body.preview ? !previewModel : !labChatEnabled) throw new AppError("NOT_FOUND");
      const result = await labChat(req.body, req.body.preview ? previewModel : model, fetchModel);
      if (req.body.preview && previewModel?.previewState) {
        reply.header("x-duohealth-lab-preview-state", previewModel.previewState());
      }
      return result;
    },
  );
}
