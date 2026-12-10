import { Expo, type ExpoPushMessage, type ExpoPushTicket } from "expo-server-sdk";

/** What the gateway hands to a push service: a token, a neutral text and ids only. */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** Ids the app needs to open the right screen — never names, dates or clinics */
  data: { inboxId: string; role: string; kind: string };
}

export type PushTicket =
  { status: "ok"; id: string } | { status: "error"; message: string; details?: { error?: string } };

export interface PushSender {
  readonly name: "expo" | "off" | "memory";
  /** One ticket per message, in order. */
  send(messages: PushMessage[]): Promise<PushTicket[]>;
}

/** Android channel created by the app (lib/push.ts) — keep the ids in step. */
export const ANDROID_CHANNEL_ID = "default";

/**
 * Expo Push API (expo-server-sdk): one HTTPS call per 100 messages; Expo forwards to APNs (iOS)
 * and FCM (Android). EXPO_ACCESS_TOKEN is needed only if "enhanced push security" is turned on
 * for the EAS project.
 */
export class ExpoPushSender implements PushSender {
  readonly name = "expo" as const;
  private readonly expo: Expo;

  constructor(accessToken?: string) {
    this.expo = new Expo(accessToken ? { accessToken } : {});
  }

  async send(messages: PushMessage[]): Promise<PushTicket[]> {
    const expoMessages: ExpoPushMessage[] = messages.map((m) => ({
      to: m.to,
      title: m.title,
      body: m.body,
      data: m.data,
      sound: "default",
      priority: "high",
      channelId: ANDROID_CHANNEL_ID,
    }));
    const tickets: ExpoPushTicket[] = [];
    for (const chunk of this.expo.chunkPushNotifications(expoMessages)) {
      tickets.push(...(await this.expo.sendPushNotificationsAsync(chunk)));
    }
    return tickets;
  }
}

/** PUSH_PROVIDER=off: the inbox still works, nothing leaves the gateway. */
export class DisabledPushSender implements PushSender {
  readonly name = "off" as const;
  async send(messages: PushMessage[]): Promise<PushTicket[]> {
    return messages.map(() => ({ status: "error", message: "push is off" }));
  }
}

/** Tests: keeps what would have been sent; tokens listed in `unregistered` fail like Expo does. */
export class MemoryPushSender implements PushSender {
  readonly name = "memory" as const;
  readonly sent: PushMessage[] = [];
  readonly unregistered = new Set<string>();

  async send(messages: PushMessage[]): Promise<PushTicket[]> {
    return messages.map((m, i) => {
      if (this.unregistered.has(m.to)) {
        return {
          status: "error",
          message: `${m.to} is not a registered push notification recipient`,
          details: { error: "DeviceNotRegistered" },
        };
      }
      this.sent.push(m);
      return { status: "ok", id: `ticket-${this.sent.length}-${i}` };
    });
  }
}
