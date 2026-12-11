import { z } from "zod";
import {
  type BookingExampleIntentSchema,
  type LabExampleResponseSchema,
  LabMarkerSchema,
  LabQuestionSchema,
  type BookingExampleId,
  type LabExampleId,
} from "@mydoc/shared";

type BookingIntent = z.infer<typeof BookingExampleIntentSchema>;
type LabResponse = z.infer<typeof LabExampleResponseSchema>;
type LabRow = Omit<LabResponse["rows"][number], "status" | "wording">;

export const bookingExamples: Record<
  BookingExampleId,
  { ru: string; kk: string; intent: BookingIntent }
> = {
  cardiology: {
    ru: "Нужен кардиолог в филиале Центр, в ближайшие семь дней, после 09:00",
    kk: "Орталық филиалында алдағы жеті күнде сағат 09:00-ден кейін кардиолог керек",
    intent: { specialty: "cardiology", branch: "center", period: "week", after: "09:00" },
  },
  late: {
    ru: "Нужен терапевт в филиале Центр, в ближайшие семь дней, после 23:00",
    kk: "Орталық филиалында алдағы жеті күнде сағат 23:00-ден кейін терапевт керек",
    intent: { specialty: "therapy", branch: "center", period: "week", after: "23:00" },
  },
};

const labExamples: Record<LabExampleId, LabRow[]> = {
  "blood-count": [
    {
      marker: "hemoglobin",
      value: 112,
      unit: "g/L",
      reference: { min: 120, max: 150, unit: "g/L" },
    },
    {
      marker: "leukocytes",
      value: 6.4,
      unit: "10⁹/L",
      reference: { min: 4, max: 9, unit: "10⁹/L" },
    },
  ],
  "iron-panel": [
    { marker: "ferritin", value: 52, unit: "µg/L", reference: { min: 15, max: 150, unit: "µg/L" } },
    { marker: "iron", value: 32, unit: "µmol/L", reference: { min: 8, max: 30, unit: "µmol/L" } },
  ],
  "unit-check": [
    {
      marker: "hemoglobin",
      value: 12.5,
      unit: "g/dL",
      reference: { min: 120, max: 150, unit: "g/L" },
    },
    { marker: "ferritin", value: 25, unit: "µg/L", reference: null },
  ],
};

export function referenceStatus({
  value,
  unit,
  reference,
}: LabRow): LabResponse["rows"][number]["status"] {
  if (!reference || reference.unit !== unit || reference.min > reference.max) return "unavailable";
  if (value < reference.min) return "below";
  if (value > reference.max) return "above";
  return "within";
}

export function checkedLabExample(example: LabExampleId) {
  return labExamples[example].map((row) => ({ ...row, status: referenceStatus(row) }));
}

/** The model selects trusted wording and question IDs. Numbers, statuses and prose are fixed. */
export const LabEditorialSchema = z.strictObject({
  explanations: z
    .array(
      z.strictObject({
        marker: LabMarkerSchema,
        wording: z.enum(["short", "context"]),
      }),
    )
    .length(2),
  questions: z
    .array(LabQuestionSchema)
    .min(2)
    .max(3)
    .refine((questions) => new Set(questions).size === questions.length),
});
