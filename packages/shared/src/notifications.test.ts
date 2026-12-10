import { describe, expect, it } from "vitest";
import {
  DeviceRegisterBodySchema,
  NOTIFICATION_MATRIX,
  neutralPushText,
  notificationEventsOf,
} from "./api/notifications";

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
