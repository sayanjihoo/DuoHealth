import { randomUUID } from "node:crypto";
import {
  AppError,
  INBOX_TEXTS,
  NOTIFICATION_MATRIX,
  neutralPushText,
  notificationEventsOf,
  type DeviceDto,
  type DeviceRegisterBody,
  type NotificationSettingsResponse,
  type NotificationSettingsUpdateBody,
} from "@mydoc/shared";
import type { AuthContext } from "../auth/sessions";
import { audit, type GatewayDeps } from "../http/context";
import type { DeviceRecord, InboxItem } from "../storage/types";
import type { PushSender } from "./push";

/** Push tokens may show up in provider errors; they never go to the logs. */
const scrub = (text: string) => text.replace(/Expo(nent)?PushToken\[[^\]]*\]/g, "[push-token]");

/**
 * Notifications (ТЗ 4.11, 5.11, 8): every event goes to the in-app inbox; a push goes out only
 * if the user wants it for that event (defaults: NOTIFICATION_MATRIX — no push for what the
 * clinic's WhatsApp already sends) and only to phones whose session is alive and is in the same
 * role. Push texts are neutral; details open in the app after login.
 */
export class Notifications {
  constructor(
    private readonly deps: GatewayDeps,
    private readonly sender: PushSender,
    private readonly log?: (obj: object, msg: string) => void,
  ) {}

  get pushEnabled(): boolean {
    return this.sender.name !== "off";
  }

  /** The only way an event reaches a person: inbox line first, then push if wanted. */
  async deliver(item: InboxItem): Promise<void> {
    if (!(await this.deps.registry.allowsAccountAccess(item.clinicId))) return;
    await this.deps.storage.inbox.add(item);
    if (!this.pushEnabled) return;
    try {
      await this.push(item);
    } catch (error) {
      // A push service outage must never break the change feed or the waitlist.
      this.log?.(
        { kind: item.kind, err: scrub(error instanceof Error ? error.message : String(error)) },
        "push failed",
      );
    }
  }

  /**
   * ТЗ 4.11 «готовы результаты»: MyDoc's change feed has no such event, but the doctor finishes
   * the protocol and signs documents through this gateway, so it knows the moment itself. Tells
   * every account linked to the visit's patient card; one unread line per visit, so a protocol
   * and two documents of the same visit are one notification. Never throws: the protocol is
   * already saved in the MIS, and the doctor must not see an error because of a notification.
   */
  async visitResults(
    clinicId: string,
    visit: { id: number; patientId: number; day: string; time: string },
  ): Promise<void> {
    try {
      const text = INBOX_TEXTS.patient["visit.results"];
      const members = await this.deps.storage.memberships.findByMyDocId(
        clinicId,
        "patient",
        visit.patientId,
      );
      for (const m of members) {
        const recent = await this.deps.storage.inbox.list(m.userId, "patient", 50);
        const pending = recent.some(
          (i) =>
            i.kind === "visit.results" &&
            !i.readAt &&
            i.clinicId === clinicId &&
            i.appointmentId === visit.id,
        );
        if (pending) continue;
        await this.deliver({
          id: randomUUID(),
          userId: m.userId,
          role: "patient",
          clinicId,
          kind: "visit.results",
          title: text.title,
          body: text.body,
          appointmentId: visit.id,
          offerId: null,
          day: visit.day,
          time: visit.time,
          createdAt: new Date(this.deps.now()),
          readAt: null,
        });
      }
    } catch (error) {
      this.log?.(
        { clinicId, err: error instanceof Error ? error.message : String(error) },
        "visit results notification failed",
      );
    }
  }

  private async push(item: InboxItem): Promise<void> {
    const rule = NOTIFICATION_MATRIX[item.role][item.kind];
    if (!rule) return;
    const prefs = await this.deps.storage.pushPreferences.get(item.userId, item.role);
    if (!(prefs[item.kind] ?? rule.pushByDefault)) return;

    const now = this.deps.now();
    const targets: DeviceRecord[] = [];
    for (const device of await this.deps.storage.devices.listByUser(item.userId)) {
      const session = await this.deps.storage.sessions.get(device.sessionId);
      if (!session || session.revokedAt || session.expiresAt.getTime() <= now) {
        await this.deps.storage.devices.remove(device.id);
        continue;
      }
      // A phone gets pushes of the role active on it: switching roles never leaks the other one.
      if (session.activeRole === item.role) targets.push(device);
    }
    if (targets.length === 0) return;

    const text = neutralPushText(item.role, item.kind);
    const tickets = await this.sender.send(
      targets.map((d) => ({
        to: d.expoPushToken,
        ...text,
        data: { inboxId: item.id, role: item.role, kind: item.kind },
      })),
    );
    for (const [i, ticket] of tickets.entries()) {
      if (ticket.status === "ok") continue;
      if (ticket.details?.error === "DeviceNotRegistered") {
        // The app was removed or push was turned off in the phone's settings.
        await this.deps.storage.devices.remove(targets[i]!.id);
      } else {
        this.log?.(
          { kind: item.kind, error: ticket.details?.error ?? scrub(ticket.message) },
          "push ticket error",
        );
      }
    }
  }

  async settings(auth: AuthContext): Promise<NotificationSettingsResponse> {
    const prefs = await this.deps.storage.pushPreferences.get(auth.user.id, auth.role);
    return {
      role: auth.role,
      settings: notificationEventsOf(auth.role).map((event) => {
        const rule = NOTIFICATION_MATRIX[auth.role][event]!;
        return {
          event,
          label: rule.label,
          push: prefs[event] ?? rule.pushByDefault,
          pushByDefault: rule.pushByDefault,
          whatsapp: rule.whatsapp,
        };
      }),
      devices: await this.deps.storage.devices.countBySession(auth.session.id),
      pushEnabled: this.pushEnabled,
    };
  }

  async updateSettings(
    auth: AuthContext,
    body: NotificationSettingsUpdateBody,
  ): Promise<NotificationSettingsResponse> {
    const allowed = new Set(notificationEventsOf(auth.role));
    if (body.settings.some((s) => !allowed.has(s.event))) {
      throw new AppError("VALIDATION", "Такого уведомления нет в текущей роли.");
    }
    await this.deps.storage.pushPreferences.set(
      auth.user.id,
      auth.role,
      Object.fromEntries(body.settings.map((s) => [s.event, s.push])),
    );
    await audit(this.deps, auth, "notifications.settings");
    return this.settings(auth);
  }

  async registerDevice(auth: AuthContext, body: DeviceRegisterBody): Promise<DeviceDto> {
    const now = new Date(this.deps.now());
    const device = await this.deps.storage.devices.upsert({
      id: randomUUID(),
      userId: auth.user.id,
      sessionId: auth.session.id,
      expoPushToken: body.expoPushToken,
      platform: body.platform,
      createdAt: now,
      lastSeenAt: now,
    });
    await audit(this.deps, auth, "device.register", { entity: "device", entityId: device.id });
    return { id: device.id, platform: device.platform, createdAt: device.createdAt.toISOString() };
  }

  async removeDevice(auth: AuthContext, id: string): Promise<void> {
    const device = await this.deps.storage.devices.get(id);
    if (!device || device.userId !== auth.user.id) {
      throw new AppError("NOT_FOUND", "Устройство не найдено.");
    }
    await this.deps.storage.devices.remove(id);
    await audit(this.deps, auth, "device.remove", { entity: "device", entityId: id });
  }

  /** Logout: the phone stops getting pushes at once (a shared phone shows nothing new). */
  async forgetSession(sessionId: string): Promise<void> {
    await this.deps.storage.devices.removeBySession(sessionId);
  }
}
