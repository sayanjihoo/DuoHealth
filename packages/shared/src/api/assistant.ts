import { z } from "zod";

export const AssistantLocaleSchema = z.enum(["ru", "kk"]);
export const BookingExampleIdSchema = z.enum(["cardiology", "late"]);
export type BookingExampleId = z.infer<typeof BookingExampleIdSchema>;

export const BookingExampleRequestSchema = z.strictObject({
  example: BookingExampleIdSchema,
  locale: AssistantLocaleSchema,
});

export const BookingExampleIntentSchema = z.strictObject({
  specialty: z.enum(["cardiology", "therapy"]),
  branch: z.literal("center"),
  period: z.literal("week"),
  after: z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/),
});

const ModeSchema = z.enum(["local", "model"]);
export const BookingExampleResponseSchema = z.object({
  mode: ModeSchema,
  intent: BookingExampleIntentSchema,
});

export const LabExampleIdSchema = z.enum(["blood-count", "iron-panel", "unit-check"]);
export type LabExampleId = z.infer<typeof LabExampleIdSchema>;
export const LabMarkerSchema = z.enum(["hemoglobin", "leukocytes", "ferritin", "iron"]);
export const LabComparisonReasonSchema = z.enum([
  "missing-reference",
  "unit-mismatch",
  "invalid-reference",
  "invalid-result",
]);
export type LabComparisonReason = z.infer<typeof LabComparisonReasonSchema>;
export const LabQuestionSchema = z.enum(["context", "repeat", "previous", "units"]);

export const LabExampleRequestSchema = z.strictObject({
  example: LabExampleIdSchema,
  locale: AssistantLocaleSchema,
});

export const LabExampleResponseSchema = z.object({
  mode: ModeSchema,
  rows: z.array(
    z.object({
      marker: LabMarkerSchema,
      value: z.number(),
      unit: z.string(),
      reference: z.object({ min: z.number(), max: z.number(), unit: z.string() }).nullable(),
      status: z.enum(["within", "above", "below", "unavailable"]),
      reason: LabComparisonReasonSchema.nullable().optional(),
      wording: z.enum(["short", "context"]),
    }),
  ),
  questions: z.array(LabQuestionSchema).min(2).max(3),
});
