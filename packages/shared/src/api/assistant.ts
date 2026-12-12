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
export type LabMarker = z.infer<typeof LabMarkerSchema>;
export const LabStatusSchema = z.enum(["within", "above", "below", "unavailable"]);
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

export const LabFactSchema = z.object({
  marker: LabMarkerSchema,
  value: z.number(),
  unit: z.string(),
  reference: z.object({ min: z.number(), max: z.number(), unit: z.string() }).nullable(),
  status: LabStatusSchema,
  reason: LabComparisonReasonSchema.nullable().optional(),
});
export type LabFact = z.infer<typeof LabFactSchema>;

export const LabExampleResponseSchema = z.object({
  mode: ModeSchema,
  chatAvailable: z.literal(true).optional(),
  labModelPreview: z.literal(true).optional(),
  rows: z.array(LabFactSchema.extend({ wording: z.enum(["short", "context"]) })),
  questions: z.array(LabQuestionSchema).min(2).max(3),
});

export const LAB_CHAT_MAX_INPUT = 360;
export const LAB_CHAT_MAX_CONTEXT = 4;

export const LabQuestionCueSchema = z.enum([
  "ferritin",
  "iron-food",
  "vitamin-c",
  "coffee",
  "exercise",
  "fasting",
  "repeat",
  "trend",
  "reference",
  "urgency",
]);
export type LabQuestionCue = z.infer<typeof LabQuestionCueSchema>;

// No free-text field can cross the model boundary, including in previous turns.
export const LabChatIntentSchema = z.strictObject({
  topic: z.enum([
    "results",
    "explain",
    "presence",
    "iron-cause",
    "improve",
    "causes",
    "food",
    "recheck",
    "concern",
    "compare",
    "visit",
    "clinical",
    "clarify",
  ]),
  marker: LabMarkerSchema.nullable(),
  filter: LabStatusSchema.nullable(),
  detail: z.boolean(),
  cues: z.array(LabQuestionCueSchema).max(4).optional(),
  followUp: z.enum(["requirement", "consumed"]).optional(),
});
export type LabChatIntent = z.infer<typeof LabChatIntentSchema>;

export const LabChatRequestSchema = z.strictObject({
  example: LabExampleIdSchema,
  locale: AssistantLocaleSchema,
  current: LabChatIntentSchema,
  history: z.array(LabChatIntentSchema).max(LAB_CHAT_MAX_CONTEXT),
  preview: z.literal(true).optional(),
});
export type LabChatRequest = z.infer<typeof LabChatRequestSchema>;

export const LabChatResponseSchema = z.object({
  mode: ModeSchema,
  provider: z.enum(["used", "unconfigured", "fallback", "skipped"]),
  intent: LabChatIntentSchema,
  rows: z.array(LabFactSchema).max(4),
  guidance: z.string().max(200).nullable(),
  answer: z.string().min(16).max(280).optional(),
  focus: LabQuestionCueSchema.optional(),
});
export type LabChatResponse = z.infer<typeof LabChatResponseSchema>;
