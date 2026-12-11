import { randomUUID } from "node:crypto";
import {
  AppError,
  INBOX_TEXTS,
  addDaysToMyDocDate,
  isAppError,
  todayInMyDoc,
  type Appointment,
  type WaitlistCreateBody,
  type WaitlistSubscriptionDto,
} from "@mydoc/shared";
import { isMyDocError, toAppError } from "@mydoc/mydoc-client";
import type { AuthContext } from "../auth/sessions";
import { audit, membershipOf, type GatewayDeps } from "../http/context";
import {
  availability,
  changeAllowed,
  createAppointment,
  loadOwnAppointment,
  rescheduleAppointment,
  statusOf,
  timesOf,
} from "../patient/appointments";
import type { WaitlistOffer, WaitlistSubscription } from "../storage/types";

/**
 * Waitlist — the extra task of the case (AGENTS.md §11).
 * Problem: a patient found no convenient time or is booked far ahead, while cancelled visits stay
 * empty. When MyDoc's change feed shows a freed slot, we offer it to the first subscribers;
 * nothing is reserved in MyDoc — whoever books first gets it.
 */
export const WAITLIST = {
  maxActivePerUser: 5,
  /** Subscribers notified about one freed slot (AGENTS.md §11) */
  offersPerSlot: 3,
  /** Availability checks per clinic per minute — the 1 req / 2 s budget is shared with people */
  checksPerMinute: 6,
  horizonDays: 30,
} as const;

export class Waitlist {
  private readonly budget = new Map<string, { windowStart: number; used: number }>();

  constructor(private readonly deps: GatewayDeps) {}

  private now(): Date {
    return new Date(this.deps.now());
  }

  /** Token bucket per clinic: background checks never eat the budget of waiting people. */
  private take(clinicId: string, cost: number): boolean {
    const now = this.deps.now();
    const b = this.budget.get(clinicId) ?? { windowStart: now, used: 0 };
    if (now - b.windowStart >= 60_000) {
      b.windowStart = now;
      b.used = 0;
    }
    if (b.used + cost > WAITLIST.checksPerMinute) return false;
    b.used += cost;
    this.budget.set(clinicId, b);
    return true;
  }

  async subscribe(auth: AuthContext, body: WaitlistCreateBody): Promise<WaitlistSubscription> {
    const membership = await membershipOf(this.deps, auth, body.clinicId);
    const now = this.now();
    const today = todayInMyDoc(now);
    const active = (await this.deps.storage.waitlist.listByUser(auth.user.id)).filter(
      (s) => s.status === "active",
    );
    if (active.length >= WAITLIST.maxActivePerUser) {
      throw new AppError(
        "CONFLICT",
        `Можно ждать не больше ${WAITLIST.maxActivePerUser} записей одновременно. Отмените одну из подписок.`,
      );
    }

    let sub: WaitlistSubscription = {
      id: randomUUID(),
      userId: auth.user.id,
      clinicId: body.clinicId,
      branchId: body.branchId,
      doctorId: body.doctorId,
      serviceIds: body.serviceIds,
      dateFrom: body.dateFrom < today ? today : body.dateFrom,
      dateTo: body.dateTo,
      appointmentId: null,
      appointmentStart: null,
      status: "active",
      createdAt: now,
    };

    if (body.appointmentId) {
      // "Хочу раньше": doctor, branch and services come from the patient's own visit.
      const row = await loadOwnAppointment(this.deps, membership, body.appointmentId);
      const t = timesOf(row);
      if (!changeAllowed(statusOf(row), t.startsAt, now)) {
        throw new AppError("CONFLICT", "Эту запись уже нельзя перенести в приложении.");
      }
      sub = {
        ...sub,
        branchId: row.branch_id,
        doctorId: row.master_id,
        serviceIds: row.details.map((d) => d.service_id),
        dateFrom: today,
        dateTo: t.day,
        appointmentId: row.id,
        appointmentStart: `${t.day} ${t.timeFrom}`,
      };
    }
    if (sub.dateTo < today) throw new AppError("VALIDATION", "Период ожидания уже прошёл.");
    if (sub.dateTo > addDaysToMyDocDate(today, WAITLIST.horizonDays)) {
      throw new AppError("VALIDATION", `Ждать можно не дальше ${WAITLIST.horizonDays} дней.`);
    }
    if (
      active.some(
        (s) =>
          s.doctorId === sub.doctorId &&
          s.appointmentId === sub.appointmentId &&
          s.clinicId === sub.clinicId,
      )
    ) {
      throw new AppError("CONFLICT", "Вы уже ждёте время у этого врача.");
    }

    await this.deps.storage.waitlist.create(sub);
    await audit(this.deps, auth, "waitlist.subscribe", {
      clinicId: sub.clinicId,
      entity: "waitlist",
      entityId: sub.id,
    });
    // A slot may already be free: check once in the background.
    void this.checkGroup(sub.clinicId, [sub]).catch(() => undefined);
    return sub;
  }

  async cancel(auth: AuthContext, id: string): Promise<void> {
    const sub = await this.deps.storage.waitlist.get(id);
    if (
      !sub ||
      sub.userId !== auth.user.id ||
      !(await this.deps.registry.allowsAccountAccess(sub.clinicId))
    ) {
      throw new AppError("NOT_FOUND", "Подписка не найдена.");
    }
    if (sub.status === "active")
      await this.deps.storage.waitlist.update(id, { status: "cancelled" });
  }

  /** Called by the sync worker when MyDoc shows a cancelled or moved visit of this doctor. */
  async onSlotFreed(clinicId: string, doctorId: number): Promise<void> {
    const subs = (await this.deps.storage.waitlist.listActive(clinicId)).filter(
      (s) => s.doctorId === doctorId,
    );
    await this.checkGroup(clinicId, subs);
  }

  /** Periodic sweep (every 10 min): expire old subscriptions, check the rest within budget. */
  async sweep(clinicId: string): Promise<void> {
    const today = todayInMyDoc(this.now());
    const subs = await this.deps.storage.waitlist.listActive(clinicId);
    for (const s of subs) {
      if (s.dateTo < today) await this.deps.storage.waitlist.update(s.id, { status: "expired" });
    }
    await this.checkGroup(
      clinicId,
      subs.filter((s) => s.dateTo >= today),
    );
  }

  /**
   * Subscriptions with the same doctor, branch and services share one availability check; the
   * earliest fitting start goes to up to 3 of them, oldest first.
   */
  private async checkGroup(clinicId: string, subs: WaitlistSubscription[]): Promise<void> {
    if (subs.length === 0 || !(await this.deps.registry.allowsAccountAccess(clinicId))) return;
    const groups = new Map<string, WaitlistSubscription[]>();
    for (const s of subs) {
      const key = `${s.doctorId}:${s.branchId}:${[...s.serviceIds].sort().join(",")}`;
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    for (const group of groups.values()) {
      group.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const first = group[0]!;
      const slot = await this.findSlot(clinicId, first, group);
      if (!slot) continue;
      let sent = 0;
      for (const s of group) {
        if (sent >= WAITLIST.offersPerSlot) break;
        if (!this.fits(s, slot.day, slot.time)) continue;
        const previous = await this.deps.storage.waitlist.offersOf(s.id);
        if (previous.some((o) => o.day === slot.day && o.time === slot.time)) continue;
        await this.offer(s, slot.day, slot.time);
        sent += 1;
      }
    }
  }

  private fits(s: WaitlistSubscription, day: string, time: string): boolean {
    if (day < s.dateFrom || day > s.dateTo) return false;
    return !s.appointmentStart || `${day} ${time}` < s.appointmentStart;
  }

  /** Earliest start that fits at least one subscription of the group, within budget. */
  private async findSlot(
    clinicId: string,
    first: WaitlistSubscription,
    group: WaitlistSubscription[],
  ): Promise<{ day: string; time: string } | null> {
    if (!this.take(clinicId, 1)) return null;
    this.deps.directory.invalidateDoctorSlots(clinicId, first.doctorId);
    const q = { branchId: first.branchId, serviceIds: first.serviceIds, doctorId: first.doctorId };
    const now = this.now();
    const from = group.reduce((m, s) => (s.dateFrom < m ? s.dateFrom : m), first.dateFrom);
    const to = group.reduce((m, s) => (s.dateTo > m ? s.dateTo : m), first.dateTo);
    let res;
    try {
      res = await availability(this.deps, clinicId, { ...q, date: from }, now);
    } catch {
      return null;
    }
    const pick = (day: string, times: { time: string }[]) => {
      const t = times.find((x) => group.some((s) => this.fits(s, day, x.time)));
      return t ? { day, time: t.time } : null;
    };
    const direct = pick(res.date, res.times);
    if (direct) return direct;
    const next = res.availableDates.find((d) => d > res.date && d >= from && d <= to);
    if (!next || !this.take(clinicId, 1)) return null;
    try {
      const day = await availability(this.deps, clinicId, { ...q, date: next }, now);
      return pick(day.date, day.times);
    } catch {
      return null;
    }
  }

  private async offer(s: WaitlistSubscription, day: string, time: string): Promise<void> {
    const offer: WaitlistOffer = {
      id: randomUUID(),
      subscriptionId: s.id,
      clinicId: s.clinicId,
      day,
      time,
      sentAt: this.now(),
      outcome: "sent",
    };
    await this.deps.storage.waitlist.addOffer(offer);
    await this.deps.notifications.deliver({
      id: randomUUID(),
      userId: s.userId,
      role: "patient",
      clinicId: s.clinicId,
      kind: "waitlist.offer",
      title: INBOX_TEXTS.patient["waitlist.offer"].title,
      body: INBOX_TEXTS.patient["waitlist.offer"].body,
      appointmentId: s.appointmentId,
      offerId: offer.id,
      day,
      time,
      createdAt: this.now(),
      readAt: null,
    });
  }

  /**
   * «Записаться» or «Перенести мою запись» in one tap. Booking uses the offer id as the
   * Idempotency-Key, so a double tap never books twice.
   */
  async accept(auth: AuthContext, offerId: string): Promise<Appointment> {
    const offer = await this.deps.storage.waitlist.getOffer(offerId);
    const sub = offer ? await this.deps.storage.waitlist.get(offer.subscriptionId) : null;
    if (!offer || !sub || sub.userId !== auth.user.id) {
      throw new AppError("NOT_FOUND", "Предложение не найдено.");
    }
    if (offer.outcome === "taken") throw new AppError("SLOT_TAKEN", "Это время уже заняли.");
    if (sub.status !== "active" && offer.outcome !== "booked") {
      throw new AppError("CONFLICT", "Подписка уже закрыта.");
    }
    const membership = await membershipOf(this.deps, auth, sub.clinicId);
    const now = this.now();
    try {
      const appointment = sub.appointmentId
        ? await rescheduleAppointment(
            this.deps,
            auth,
            membership,
            sub.appointmentId,
            { day: offer.day, time: offer.time },
            now,
          )
        : (
            await createAppointment(
              this.deps,
              auth,
              membership,
              {
                branchId: sub.branchId,
                serviceIds: sub.serviceIds,
                doctorId: sub.doctorId,
                day: offer.day,
                time: offer.time,
              },
              `waitlist-${offer.id}`,
              now,
            )
          ).appointment;
      await this.deps.storage.waitlist.updateOffer(offer.id, { outcome: "booked" });
      await this.deps.storage.waitlist.update(sub.id, { status: "fulfilled" });
      return appointment;
    } catch (error) {
      const code = isAppError(error)
        ? error.code
        : isMyDocError(error)
          ? toAppError(error).code
          : null;
      if (code === "SLOT_TAKEN" || code === "NO_WINDOW") {
        await this.deps.storage.waitlist.updateOffer(offer.id, { outcome: "taken" });
        throw new AppError(
          "SLOT_TAKEN",
          "Это время уже заняли. Подписка остаётся — сообщим о следующем.",
        );
      }
      throw error;
    }
  }

  async toDto(sub: WaitlistSubscription): Promise<WaitlistSubscriptionDto> {
    const [record, doctor, services, offers] = await Promise.all([
      this.deps.registry.get(sub.clinicId),
      this.deps.directory.doctor(sub.clinicId, sub.doctorId),
      this.deps.directory.serviceMap(sub.clinicId).catch(() => new Map()),
      this.deps.storage.waitlist.offersOf(sub.id),
    ]);
    return {
      id: sub.id,
      clinicId: sub.clinicId,
      clinicName: record.name,
      branchId: sub.branchId,
      doctor,
      services: sub.serviceIds.map((id) => services.get(id)?.name ?? `Услуга №${id}`),
      dateFrom: sub.dateFrom,
      dateTo: sub.dateTo,
      appointmentId: sub.appointmentId,
      appointmentStart: sub.appointmentStart,
      status: sub.status,
      createdAt: sub.createdAt.toISOString(),
      offers: offers.map((o) => ({
        id: o.id,
        day: o.day,
        time: o.time,
        sentAt: o.sentAt.toISOString(),
        outcome: o.outcome,
      })),
    };
  }
}
