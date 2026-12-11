import { z } from "zod";
import { RoleSchema, type Role } from "./auth";
import { NOTIFICATION_LABELS } from "../texts";

// ---------- push notifications (ТЗ 4.11, 5.11, 8.2, 10.5) ----------

/** Events the app knows about; the same names as inbox items. */
export const NotificationEventSchema = z.enum([
  "appointment.created",
  "appointment.updated",
  "appointment.cancelled",
  "waitlist.offer",
  /** The doctor finished the protocol or signed a document (ТЗ 4.11 «готовы результаты») */
  "visit.results",
]);
export type NotificationEvent = z.infer<typeof NotificationEventSchema>;

interface ChannelRule {
  /** Russian label for the settings screen */
  label: string;
  /** The clinic's WhatsApp (Green API) already sends it (ТЗ 8.1) */
  whatsapp: boolean;
  /** Push is on unless the user turns it off */
  pushByDefault: boolean;
}

/**
 * Channel matrix (AGENTS.md §8.9) — a proposal to agree with MyDoc (ТЗ 8.2). Whatever the
 * clinic already sends to WhatsApp gets no push by default, so people are not notified twice;
 * what WhatsApp does not send (earlier time from the waitlist, changes in a doctor's schedule)
 * gets a push by default. The inbox of the app always gets every event.
 */
export const NOTIFICATION_MATRIX: Record<Role, Partial<Record<NotificationEvent, ChannelRule>>> = {
  patient: {
    "waitlist.offer": {
      label: NOTIFICATION_LABELS.patient["waitlist.offer"],
      whatsapp: false,
      pushByDefault: true,
    },
    // Not in MyDoc's change feed and not sent by WhatsApp: the gateway knows it itself.
    "visit.results": {
      label: NOTIFICATION_LABELS.patient["visit.results"],
      whatsapp: false,
      pushByDefault: true,
    },
    "appointment.created": {
      label: NOTIFICATION_LABELS.patient["appointment.created"],
      whatsapp: true,
      pushByDefault: false,
    },
    "appointment.updated": {
      label: NOTIFICATION_LABELS.patient["appointment.updated"],
      whatsapp: true,
      pushByDefault: false,
    },
    "appointment.cancelled": {
      label: NOTIFICATION_LABELS.patient["appointment.cancelled"],
      whatsapp: true,
      pushByDefault: false,
    },
  },
  doctor: {
    "appointment.created": {
      label: NOTIFICATION_LABELS.doctor["appointment.created"],
      whatsapp: true,
      pushByDefault: false,
    },
    "appointment.updated": {
      label: NOTIFICATION_LABELS.doctor["appointment.updated"],
      whatsapp: false,
      pushByDefault: true,
    },
    "appointment.cancelled": {
      label: NOTIFICATION_LABELS.doctor["appointment.cancelled"],
      whatsapp: false,
      pushByDefault: true,
    },
  },
};

/** Events of a role in the order of the settings screen. */
export function notificationEventsOf(role: Role): NotificationEvent[] {
  return Object.keys(NOTIFICATION_MATRIX[role]) as NotificationEvent[];
}

/**
 * The only texts a push may carry (ТЗ 10.5): no clinic, date, doctor, service or name — the
 * lock screen is not private, and the text passes through Expo, Apple and Google.
 */
export function neutralPushText(
  role: Role,
  event: NotificationEvent,
): { title: string; body: string } {
  if (event === "waitlist.offer") {
    return {
      title: "MyDoc",
      body: "Появилось более раннее время для вашей записи. Откройте MyDoc.",
    };
  }
  return role === "doctor"
    ? { title: "MyDoc", body: "Есть изменения в вашем расписании. Откройте MyDoc." }
    : { title: "MyDoc", body: "Есть обновление по вашей записи. Откройте MyDoc." };
}

/** Expo push token as returned by getExpoPushTokenAsync(). */
export const ExpoPushTokenSchema = z
  .string()
  .max(200)
  .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_\-:.]+\]$/, "Неверный токен push-уведомлений");

export const DeviceRegisterBodySchema = z.object({
  expoPushToken: ExpoPushTokenSchema,
  platform: z.enum(["ios", "android"]),
});
export type DeviceRegisterBody = z.infer<typeof DeviceRegisterBodySchema>;

export const DeviceSchema = z.object({
  id: z.string(),
  platform: z.enum(["ios", "android"]),
  createdAt: z.string(),
});
export const DeviceResponseSchema = z.object({ device: DeviceSchema });
export type DeviceDto = z.infer<typeof DeviceSchema>;

export const NotificationSettingSchema = z.object({
  event: NotificationEventSchema,
  label: z.string(),
  push: z.boolean(),
  pushByDefault: z.boolean(),
  /** The clinic's WhatsApp already sends this event (ТЗ 8.1) */
  whatsapp: z.boolean(),
});
export type NotificationSettingDto = z.infer<typeof NotificationSettingSchema>;

export const NotificationSettingsResponseSchema = z.object({
  role: RoleSchema,
  settings: z.array(NotificationSettingSchema),
  /** Phones of this session that receive push (0 — push is not set up on this phone) */
  devices: z.number().int(),
  /** false when the gateway has no push sender configured */
  pushEnabled: z.boolean(),
});
export type NotificationSettingsResponse = z.infer<typeof NotificationSettingsResponseSchema>;

// Only offer switches for events this build understands, including after a settings update.
export const MobileNotificationSettingsResponseSchema = NotificationSettingsResponseSchema.extend({
  settings: z.array(NotificationSettingSchema.extend({ event: z.string() })).transform((settings) =>
    settings.flatMap((setting) => {
      const event = NotificationEventSchema.safeParse(setting.event);
      return event.success ? [{ ...setting, event: event.data }] : [];
    }),
  ),
});

export const NotificationSettingsUpdateBodySchema = z.object({
  settings: z
    .array(z.object({ event: NotificationEventSchema, push: z.boolean() }))
    .min(1)
    .max(10),
});
export type NotificationSettingsUpdateBody = z.infer<typeof NotificationSettingsUpdateBodySchema>;
