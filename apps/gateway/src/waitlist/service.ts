import { randomUUID } from "node:crypto";
import {
  AppError,
  INBOX_TEXTS,
  addDaysToMyDocDate,
  bookingDateAllowed,
  bookingTimeAllowed,
  isAppError,
  myDocDayTimeToDate,
  todayInMyDoc,
  waitlistOfferDeadline,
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
  toAppointment,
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

export async function waitlistReport(
  deps: GatewayDeps,
  clinicIds: string[],
  source: "demo" | "mydoc",
) {
  const to = new Date(deps.now());
  const today = todayInMyDoc(to);
  const from = myDocDayTimeToDate(addDaysToMyDocDate(today, -29), "00:00");
  const [stats, offer] = await Promise.all([
    deps.storage.waitlist.stats(clinicIds, from, to),
    deps.storage.waitlist.latestOffer(clinicIds, from, to),
  ]);
  return {
    ...stats,
    windowHistory: offer
      ? {
          clinicId: offer.clinicId,
          day: offer.day,
          time: offer.time,
          releasedAt: offer.releasedAt?.toISOString() ?? null,
          sentAt: offer.sentAt.toISOString(),
          acceptedAt: offer.acceptedAt?.toISOString() ?? null,
          bookedAt: offer.bookedAt?.toISOString() ?? null,
          appointmentId: offer.bookedAppointmentId ?? null,
        }
      : null,
    periodFrom: todayInMyDoc(from),
    periodTo: today,
    source,
  };
}

type ReleasedSlot = { branchId: number; day: string; time: string; at: Date };

export class Waitlist {
  private readonly budget = new Map<string, { windowStart: number; used: number }>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly scanFrom = new Map<string, string>();

  constructor(private readonly deps: GatewayDeps) {}

  private now(): Date {
    return new Date(this.deps.now());
  }

  // The deployed gateway runs one replica. MyDoc still arbitrates bookings from other clients.
  private async serial<T>(key: string, action: () => Promise<T>): Promise<T> {
    const before = this.locks.get(key);
    const current = Promise.resolve(before)
      .catch(() => undefined)
      .then(action);
    this.locks.set(key, current);
    try {
      return await current;
    } finally {
      if (this.locks.get(key) === current) this.locks.delete(key);
    }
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

  subscribe(auth: AuthContext, body: WaitlistCreateBody): Promise<WaitlistSubscription> {
    return this.serial(`subscribe:${auth.user.id}`, () => this.createSubscription(auth, body));
  }

  private async createSubscription(
    auth: AuthContext,
    body: WaitlistCreateBody,
  ): Promise<WaitlistSubscription> {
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
      preferences: body.preferences,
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
        dateFrom: body.preferences ? sub.dateFrom : today,
        dateTo: body.preferences && sub.dateTo < t.day ? sub.dateTo : t.day,
        appointmentId: row.id,
        appointmentStart: `${t.day} ${t.timeFrom}`,
      };
    }
    if (sub.dateTo < today) throw new AppError("VALIDATION", "Период ожидания уже прошёл.");
    if (sub.dateTo > addDaysToMyDocDate(today, WAITLIST.horizonDays)) {
      throw new AppError("VALIDATION", `Ждать можно не дальше ${WAITLIST.horizonDays} дней.`);
    }
    if (!this.firstEligibleDay([sub], sub.dateFrom, sub.dateTo)) {
      throw new AppError("VALIDATION", "В периоде ожидания нет подходящих дней.");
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
    await this.serial(`visit:${sub.clinicId}`, async () => {
      const current = await this.deps.storage.waitlist.get(id);
      if (current?.status === "active") {
        await this.deps.storage.waitlist.update(id, { status: "cancelled" });
      }
    });
  }

  /** Called by the sync worker when MyDoc shows a cancelled or moved visit of this doctor. */
  async onSlotFreed(
    clinicId: string,
    doctorId: number,
    preferredDay?: string,
    released?: ReleasedSlot,
  ): Promise<void> {
    const subs = (await this.deps.storage.waitlist.listActive(clinicId)).filter(
      (s) => s.doctorId === doctorId,
    );
    await this.checkGroup(clinicId, subs, preferredDay, released);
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
  private checkGroup(
    clinicId: string,
    subs: WaitlistSubscription[],
    preferredDay?: string,
    released?: ReleasedSlot,
  ): Promise<void> {
    if (!subs.length) return Promise.resolve();
    return this.serial(`scan:${clinicId}`, async () => {
      if (!(await this.deps.registry.allowsAccountAccess(clinicId))) return;

      const groups = new Map<string, WaitlistSubscription[]>();
      for (const s of subs) {
        const key = `${clinicId}:${s.doctorId}:${s.branchId}:${[...s.serviceIds].sort().join(",")}`;
        const group = groups.get(key) ?? [];
        group.push(s);
        groups.set(key, group);
      }
      for (const [key, group] of groups) {
        group.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        await this.checkDates(key, group, preferredDay, released);
      }
    });
  }

  private allowsDay(s: WaitlistSubscription, day: string): boolean {
    return bookingDateAllowed(day, { ...s.preferences, from: s.dateFrom, to: s.dateTo });
  }

  private fits(s: WaitlistSubscription, day: string, time: string, now: Date): boolean {
    return (
      this.allowsDay(s, day) &&
      bookingTimeAllowed(time, s.preferences ?? {}) &&
      myDocDayTimeToDate(day, time) > now &&
      (!s.appointmentStart || `${day} ${time}` < s.appointmentStart)
    );
  }

  private firstEligibleDay(
    group: WaitlistSubscription[],
    from: string,
    to: string,
  ): string | undefined {
    for (let day = from; day <= to; day = addDaysToMyDocDate(day, 1)) {
      if (group.some((s) => this.allowsDay(s, day))) return day;
    }
    return undefined;
  }

  /** Resume sweeps where their request budget ended. A change-feed day gets checked first. */
  private async checkDates(
    key: string,
    group: WaitlistSubscription[],
    preferredDay?: string,
    released?: ReleasedSlot,
  ): Promise<void> {
    const first = group[0]!;
    const { clinicId, branchId, serviceIds, doctorId } = first;
    const now = this.now();
    const today = todayInMyDoc(now);
    const from = group.reduce((m, s) => (s.dateFrom < m ? s.dateFrom : m), first.dateFrom);
    const to = group.reduce((m, s) => (s.dateTo > m ? s.dateTo : m), first.dateTo);
    const start = from < today ? today : from;
    const next = this.scanFrom.get(key);
    const anchor =
      this.firstEligibleDay(group, next && next > start ? next : start, to) ??
      this.firstEligibleDay(group, start, to);
    if (!anchor) {
      this.scanFrom.delete(key);
      return;
    }
    const priority =
      preferredDay && preferredDay >= start && group.some((s) => this.allowsDay(s, preferredDay))
        ? preferredDay
        : undefined;
    let days = [...new Set(priority ? [priority, anchor] : [anchor])];
    const scanned = new Set<string>();
    const history = await Promise.all(group.map((s) => this.deps.storage.waitlist.offersOf(s.id)));
    this.deps.directory.invalidateDoctorSlots(clinicId, doctorId);

    for (let day = days.shift(); day; day = days.shift()) {
      if (!this.take(clinicId, 1)) {
        this.scanFrom.set(key, day);
        return;
      }
      let result;
      try {
        result = await availability(
          this.deps,
          clinicId,
          { branchId, serviceIds, doctorId, date: day },
          now,
        );
      } catch {
        return;
      }
      scanned.add(day);
      if (scanned.size === 1) {
        const available = result.availableDates.filter(
          (date) => date >= anchor && group.some((s) => this.allowsDay(s, date)),
        );
        days = [...new Set([...days, ...available.sort()])].filter((date) => !scanned.has(date));
      }
      if (result.date !== day) continue;

      for (const { time } of result.times) {
        let sent = history.filter((offers) =>
          offers.some(
            (o) =>
              o.day === day &&
              o.time === time &&
              (o.outcome === "booked" ||
                (o.outcome === "sent" && waitlistOfferDeadline(o) > this.now())),
          ),
        ).length;
        if (sent >= WAITLIST.offersPerSlot) continue;
        const initial = sent;
        for (const [index, s] of group.entries()) {
          if (sent >= WAITLIST.offersPerSlot) break;
          if (!this.fits(s, day, time, now)) continue;
          if (history[index]!.some((o) => o.day === day && o.time === time)) continue;
          const active = await this.deps.storage.waitlist.get(s.id);
          if (active?.status !== "active") continue;
          const releasedAt =
            released &&
            released.branchId === branchId &&
            released.day === day &&
            released.time === time &&
            released.at <= now
              ? released.at
              : null;
          await this.offer(s, day, time, releasedAt);
          sent += 1;
        }
        if (sent > initial) {
          this.scanFrom.delete(key);
          return;
        }
      }
    }
    this.scanFrom.delete(key);
  }

  private async offer(
    s: WaitlistSubscription,
    day: string,
    time: string,
    releasedAt: Date | null,
  ): Promise<void> {
    const offer: WaitlistOffer = {
      id: randomUUID(),
      subscriptionId: s.id,
      clinicId: s.clinicId,
      day,
      time,
      sentAt: this.now(),
      releasedAt,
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

  async accept(auth: AuthContext, offerId: string): Promise<Appointment> {
    const offer = await this.deps.storage.waitlist.getOffer(offerId);
    const sub = offer ? await this.deps.storage.waitlist.get(offer.subscriptionId) : null;
    if (!offer || !sub || sub.userId !== auth.user.id) {
      throw new AppError("NOT_FOUND", "Предложение не найдено.");
    }
    return this.serial(`visit:${sub.clinicId}`, () => this.acceptCurrent(auth, offerId, sub.id));
  }

  private async acceptCurrent(
    auth: AuthContext,
    offerId: string,
    subscriptionId: string,
  ): Promise<Appointment> {
    const storage = this.deps.storage.waitlist;
    const [offer, sub] = await Promise.all([
      storage.getOffer(offerId),
      storage.get(subscriptionId),
    ]);
    if (!offer || !sub) throw new AppError("NOT_FOUND", "Предложение не найдено.");
    const membership = await membershipOf(this.deps, auth, sub.clinicId);
    const now = this.now();
    const key = `waitlist-${offer.id}`;
    if (offer.outcome === "booked") {
      // Older offers stored the moved appointment on the subscription or the created one in idempotency.
      const id =
        offer.bookedAppointmentId ??
        sub.appointmentId ??
        (await this.deps.storage.idempotency.get(auth.user.id, key))?.appointmentId;
      if (id) {
        return toAppointment(
          this.deps,
          sub.clinicId,
          await loadOwnAppointment(this.deps, membership, id),
          now,
        );
      }
      throw new AppError("CONFLICT", "Предложение уже принято. Откройте «Мои записи».");
    }
    if (sub.status !== "active") throw new AppError("CONFLICT", "Подписка уже закрыта.");

    const taken = async (): Promise<never> => {
      await storage.updateOffer(offer.id, { outcome: "taken" });
      throw new AppError(
        "SLOT_TAKEN",
        "Это время уже недоступно. Подписка остаётся — сообщим о следующем.",
      );
    };
    if (offer.outcome === "taken") return taken();
    const expires = waitlistOfferDeadline(offer);
    const ended = () =>
      new AppError("CONFLICT", "Срок предложения истёк. Мы продолжим искать для вас время.");
    const body = {
      branchId: sub.branchId,
      serviceIds: sub.serviceIds,
      doctorId: sub.doctorId,
      day: offer.day,
      time: offer.time,
    };

    try {
      if (sub.appointmentId) {
        const row = await loadOwnAppointment(this.deps, membership, sub.appointmentId);
        const t = timesOf(row);
        const matchesVisit =
          row.branch_id === sub.branchId &&
          row.master_id === sub.doctorId &&
          row.details
            .map((d) => d.service_id)
            .sort()
            .join(",") === [...sub.serviceIds].sort().join(",");
        const currentStart = `${t.day} ${t.timeFrom}`;
        if (
          offer.acceptedAt &&
          matchesVisit &&
          ["waiting", "confirmed", "prepaid"].includes(statusOf(row)) &&
          currentStart === `${offer.day} ${offer.time}`
        ) {
          await storage.finishOffer(offer.id, row.id, this.now());
          return toAppointment(this.deps, sub.clinicId, row, now);
        }
        if (
          !matchesVisit ||
          currentStart !== sub.appointmentStart ||
          !changeAllowed(statusOf(row), t.startsAt, now)
        ) {
          await storage.update(sub.id, { status: "cancelled" });
          throw new AppError(
            "CONFLICT",
            "Запись изменилась. Откройте её, чтобы снова выбрать «Хочу раньше».",
          );
        }
      }
      const replay =
        !sub.appointmentId && (await this.deps.storage.idempotency.get(auth.user.id, key));
      if (!replay) {
        if (this.now() >= expires) throw ended();
        if (!this.fits(sub, offer.day, offer.time, now)) return taken();
        await storage.markAccepted(offer.id, now);
        this.deps.directory.invalidateDoctorSlots(sub.clinicId, sub.doctorId);
        const live = await availability(this.deps, sub.clinicId, { ...body, date: offer.day }, now);
        if (live.date !== offer.day || !live.times.some((start) => start.time === offer.time)) {
          return taken();
        }
        if (this.now() >= expires) throw ended();
      }
      const appointment = sub.appointmentId
        ? await rescheduleAppointment(this.deps, auth, membership, sub.appointmentId, body, now)
        : (await createAppointment(this.deps, auth, membership, body, key, now, expires))
            .appointment;
      await storage.finishOffer(offer.id, appointment.id, this.now());
      return appointment;
    } catch (error) {
      const code = isAppError(error)
        ? error.code
        : isMyDocError(error)
          ? toAppError(error).code
          : null;
      if (code === "SLOT_TAKEN" || code === "NO_WINDOW") return taken();
      throw error;
    }
  }

  async toDto(sub: WaitlistSubscription): Promise<WaitlistSubscriptionDto> {
    const [place, doctor, services, offers] = await Promise.all([
      this.deps.directory.place(sub.clinicId, sub.branchId),
      this.deps.directory.doctor(sub.clinicId, sub.doctorId),
      this.deps.directory.serviceMap(sub.clinicId).catch(() => new Map()),
      this.deps.storage.waitlist.offersOf(sub.id),
    ]);
    return {
      id: sub.id,
      clinicId: sub.clinicId,
      clinicName: place.clinicName,
      branchId: sub.branchId,
      branchName: place.branchName,
      doctor,
      services: sub.serviceIds.map((id) => services.get(id)?.name ?? `Услуга №${id}`),
      serviceIds: sub.serviceIds,
      dateFrom: sub.dateFrom,
      dateTo: sub.dateTo,
      preferences: sub.preferences,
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
        expiresAt: waitlistOfferDeadline(o).toISOString(),
      })),
    };
  }
}
