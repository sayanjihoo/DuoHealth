import { z } from "zod";
import { ClinicIdSchema } from "./me";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Дата в формате ГГГГ-ММ-ДД");
const Time = z.string().regex(/^\d{2}:\d{2}$/);

// ---------- inbox (ТЗ 4.11, 5.11, 8) ----------

export const InboxItemSchema = z.object({
  id: z.string(),
  clinicId: ClinicIdSchema,
  clinicName: z.string(),
  kind: z.enum([
    "appointment.created",
    "appointment.updated",
    "appointment.cancelled",
    "waitlist.offer",
    "visit.results",
  ]),
  /** Neutral text — no names, services or doctors (ТЗ 10) */
  title: z.string(),
  body: z.string(),
  appointmentId: z.number().int().nullable(),
  offerId: z.string().nullable(),
  day: Day.nullable(),
  time: Time.nullable(),
  createdAt: z.string(),
  read: z.boolean(),
});
export type InboxItemDto = z.infer<typeof InboxItemSchema>;

export const InboxResponseSchema = z.object({
  items: z.array(InboxItemSchema),
  unread: z.number().int(),
});
export type InboxResponse = z.infer<typeof InboxResponseSchema>;

// New gateway event kinds still render as ordinary inbox rows in older mobile builds.
const MobileInboxItemSchema = InboxItemSchema.extend({
  kind: z.string().transform((kind) => {
    const known = InboxItemSchema.shape.kind.safeParse(kind);
    return known.success ? known.data : null;
  }),
});
export type MobileInboxItemDto = z.infer<typeof MobileInboxItemSchema>;

export const MobileInboxResponseSchema = InboxResponseSchema.extend({
  items: z.array(MobileInboxItemSchema),
});

export const InboxReadBodySchema = z.object({
  ids: z.union([z.array(z.string()).max(200), z.literal("all")]),
});

// ---------- waitlist (case, section 6) ----------

export const WaitlistCreateBodySchema = z
  .object({
    clinicId: ClinicIdSchema,
    branchId: z.number().int().positive(),
    doctorId: z.number().int().positive(),
    serviceIds: z.array(z.number().int().positive()).min(1).max(10),
    dateFrom: Day,
    dateTo: Day,
    /** "Хочу раньше": an existing visit to move to an earlier time */
    appointmentId: z.number().int().positive().optional(),
  })
  .refine((b) => b.dateFrom <= b.dateTo, {
    message: "Дата «по» раньше даты «с»",
    path: ["dateTo"],
  });
export type WaitlistCreateBody = z.infer<typeof WaitlistCreateBodySchema>;

export const WaitlistOfferSchema = z.object({
  id: z.string(),
  day: Day,
  time: Time,
  sentAt: z.string(),
  outcome: z.enum(["sent", "booked", "taken"]),
});
export type WaitlistOfferDto = z.infer<typeof WaitlistOfferSchema>;

export const WaitlistSubscriptionSchema = z.object({
  id: z.string(),
  clinicId: ClinicIdSchema,
  clinicName: z.string(),
  branchId: z.number().int(),
  doctor: z.object({ id: z.number().int(), name: z.string(), position: z.string().nullable() }),
  services: z.array(z.string()),
  dateFrom: Day,
  dateTo: Day,
  appointmentId: z.number().int().nullable(),
  /** "YYYY-MM-DD HH:MM" of the visit to move */
  appointmentStart: z.string().nullable(),
  status: z.enum(["active", "fulfilled", "cancelled", "expired"]),
  createdAt: z.string(),
  offers: z.array(WaitlistOfferSchema),
});
export type WaitlistSubscriptionDto = z.infer<typeof WaitlistSubscriptionSchema>;

export const WaitlistResponseSchema = z.object({
  subscriptions: z.array(WaitlistSubscriptionSchema),
});
export const WaitlistSubscriptionResponseSchema = z.object({
  subscription: WaitlistSubscriptionSchema,
});

export const WaitlistStatsSchema = z.object({
  subscriptions: z.number().int(),
  offersSent: z.number().int(),
  slotsFilled: z.number().int(),
});
