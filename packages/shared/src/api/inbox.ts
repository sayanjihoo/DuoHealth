import { z } from "zod";
import { isMyDocDate, myDocDayTimeToDate } from "../time";
import { ClinicIdSchema } from "./me";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Дата в формате ГГГГ-ММ-ДД");
const Time = z.string().regex(/^\d{2}:\d{2}$/);

export const WAITLIST_OFFER_TTL_MS = 15 * 60_000;
export const WAITLIST_OFFER_LEAD_MS = 60_000;
export function waitlistOfferDeadline(offer: { day: string; time: string; sentAt: Date }): Date {
  return new Date(
    Math.min(
      offer.sentAt.getTime() + WAITLIST_OFFER_TTL_MS,
      myDocDayTimeToDate(offer.day, offer.time).getTime() - WAITLIST_OFFER_LEAD_MS,
    ),
  );
}

const OfferStateSchema = z.object({
  expiresAt: z.string(),
  outcome: z.enum(["sent", "booked", "taken"]),
  previousStart: z.string().optional(),
  retryable: z.boolean(),
});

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
  offerState: OfferStateSchema.optional(),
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

const ClockTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

export const WaitlistPreferencesSchema = z
  .object({
    excludedWeekdays: z.array(z.number().int().min(0).max(6)).max(6).optional(),
    after: ClockTime.optional(),
    before: ClockTime.optional(),
    afterExclusive: z.boolean().optional(),
    beforeExclusive: z.boolean().optional(),
  })
  .refine(
    (p) =>
      !p.after ||
      !p.before ||
      p.after < p.before ||
      (p.after === p.before && !p.afterExclusive && !p.beforeExclusive),
    { message: "Границы времени исключают все окна", path: ["before"] },
  );
export type WaitlistPreferences = z.infer<typeof WaitlistPreferencesSchema>;

export const WaitlistCreateBodySchema = z
  .object({
    clinicId: ClinicIdSchema,
    branchId: z.number().int().positive(),
    doctorId: z.number().int().positive(),
    serviceIds: z.array(z.number().int().positive()).min(1).max(10),
    dateFrom: Day.refine(isMyDocDate),
    dateTo: Day.refine(isMyDocDate),
    preferences: WaitlistPreferencesSchema.optional(),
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
  expiresAt: z.string().optional(),
});
export type WaitlistOfferDto = z.infer<typeof WaitlistOfferSchema>;

export const WaitlistSubscriptionSchema = z.object({
  id: z.string(),
  clinicId: ClinicIdSchema,
  clinicName: z.string(),
  branchId: z.number().int(),
  branchName: z.string().optional(),
  doctor: z.object({ id: z.number().int(), name: z.string(), position: z.string().nullable() }),
  services: z.array(z.string()),
  serviceIds: z.array(z.number().int()).optional(),
  dateFrom: Day,
  dateTo: Day,
  preferences: WaitlistPreferencesSchema.optional(),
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
  windowHistory: z
    .object({
      clinicId: ClinicIdSchema,
      day: Day,
      time: Time,
      releasedAt: z.string().nullable().optional(),
      sentAt: z.string(),
      acceptedAt: z.string().nullable(),
      bookedAt: z.string().nullable(),
      appointmentId: z.number().int().nullable(),
    })
    .nullable()
    .optional(),
  subscriptions: z.number().int(),
  offersSent: z.number().int(),
  slotsFilled: z.number().int(),
  offersAccepted: z.number().int().optional(),
  offersExpired: z.number().int().optional(),
  medianTimeToBookSeconds: z.number().nonnegative().nullable().optional(),
  periodFrom: z.string().optional(),
  periodTo: z.string().optional(),
  source: z.enum(["demo", "mydoc", "gateway"]).optional(),
});
