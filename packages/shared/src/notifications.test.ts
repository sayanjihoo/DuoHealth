import { describe, expect, it } from "vitest";
import { InboxResponseSchema, MobileInboxResponseSchema } from "./api/inbox";
import {
  DeviceRegisterBodySchema,
  MobileNotificationSettingsResponseSchema,
  NOTIFICATION_MATRIX,
  NotificationSettingsResponseSchema,
  NotificationSettingsUpdateBodySchema,
  neutralPushText,
  notificationEventsOf,
} from "./api/notifications";

describe("mobile compatibility with new notification events", () => {
  it("keeps an unknown inbox event as a plain row alongside known events", () => {
    const known = {
      id: "1",
      clinicId: "alpha",
      clinicName: "Alpha",
      kind: "waitlist.offer",
      title: "Update",
      body: "Open MyDoc.",
      appointmentId: 1,
      offerId: "offer-1",
      day: null,
      time: null,
      createdAt: "2026-12-11T00:00:00Z",
      read: false,
    };
    const unknown = { ...known, id: "2", kind: "future.event", title: "New update", offerId: null };
    const response = { items: [known, unknown], unread: 2 };

    expect(MobileInboxResponseSchema.parse(response)).toEqual({
      items: [known, { ...unknown, kind: null }],
      unread: 2,
    });
    expect(InboxResponseSchema.safeParse(response).success).toBe(false);
    expect(
      MobileInboxResponseSchema.safeParse({ ...response, items: [{ ...known, kind: 42 }] }).success,
    ).toBe(false);
  });

  it("ignores unknown switches and keeps the gateway's event validation strict", () => {
    const known = {
      event: "visit.results",
      label: "Results",
      push: true,
      pushByDefault: true,
      whatsapp: false,
    };
    const unknown = { ...known, event: "future.event" };
    const response = {
      role: "patient",
      settings: [unknown, known],
      devices: 1,
      pushEnabled: true,
    };

    expect(MobileNotificationSettingsResponseSchema.parse(response)).toEqual({
      ...response,
      settings: [known],
    });
    expect(NotificationSettingsResponseSchema.safeParse(response).success).toBe(false);
    expect(
      NotificationSettingsUpdateBodySchema.safeParse({
        settings: [{ event: unknown.event, push: true }],
      }).success,
    ).toBe(false);
  });
});

describe("push channel matrix (ТЗ 8.1, 8.2, AGENTS.md §8.9)", () => {
  it("never pushes by default what the clinic's WhatsApp already sends", () => {
    for (const role of ["patient", "doctor"] as const) {
      for (const event of notificationEventsOf(role)) {
        const rule = NOTIFICATION_MATRIX[role][event]!;
        if (rule.whatsapp) expect(rule.pushByDefault).toBe(false);
        else expect(rule.pushByDefault).toBe(true);
      }
    }
  });

  it("gives the doctor no waitlist events", () => {
    expect(notificationEventsOf("doctor")).not.toContain("waitlist.offer");
    expect(notificationEventsOf("patient")[0]).toBe("waitlist.offer");
  });

  it("keeps push texts free of clinic, date, time and names (ТЗ 10.5)", () => {
    for (const role of ["patient", "doctor"] as const) {
      for (const event of notificationEventsOf(role)) {
        const { title, body } = neutralPushText(role, event);
        const text = `${title} ${body}`;
        expect(text).not.toMatch(/\d/);
        expect(text).not.toMatch(/Альфа|Бета|врач|УЗИ|консультац/i);
        expect(body).toMatch(/Откройте MyDoc\.$/);
      }
    }
  });
});

describe("device registration body", () => {
  it("accepts Expo push tokens only", () => {
    const ok = (expoPushToken: string) =>
      DeviceRegisterBodySchema.safeParse({ expoPushToken, platform: "android" }).success;
    expect(ok("ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]")).toBe(true);
    expect(ok("ExpoPushToken[abc-DEF_123]")).toBe(true);
    expect(ok("fcm-raw-device-token")).toBe(false);
    expect(ok("ExponentPushToken[<script>]")).toBe(false);
    expect(
      DeviceRegisterBodySchema.safeParse({
        expoPushToken: "ExponentPushToken[abc]",
        platform: "web",
      }).success,
    ).toBe(false);
  });
});
