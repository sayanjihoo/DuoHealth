import { randomUUID } from "node:crypto";
import {
  JOURNAL_OPERATION,
  PRIORITY,
  type MyDocJournalLogEntry,
  type CursorPagination,
} from "@mydoc/mydoc-client";
import { formatMyDocDateTime, INBOX_TEXTS, normalizeMyDocDay, secondsToHHMM } from "@mydoc/shared";
import type { GatewayDeps } from "../http/context";
import { isMyDocPaused } from "../lib/mydocPause";
import type { InboxKind } from "../storage/types";
import type { Waitlist } from "../waitlist/service";

/**
 * Follows MyDoc's change feed (GET /journaldatalog, cursor by id) for every clinic:
 * - drops cached free time of the doctor whose visit changed;
 * - puts a neutral line into the inbox of the patient and the doctor in our app;
 * - offers a freed slot to the waitlist.
 * The first run starts from "now": history is never replayed as fresh news.
 * One poll per clinic every SYNC_INTERVAL_MS (≥ 20 s), low priority in the clinic's limiter.
 */
const MAX_PAGES_PER_TICK = 5;
const SWEEP_EVERY_MS = 10 * 60_000;

const KIND = {
  14: "appointment.created",
  15: "appointment.updated",
  16: "appointment.cancelled",
} as const satisfies Record<14 | 15 | 16, InboxKind>;

const int = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
};

export class SyncWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private readonly startedAt: Date;
  private lastSweep = 0;

  constructor(
    private readonly deps: GatewayDeps,
    private readonly waitlist: Waitlist,
    private readonly options: {
      intervalMs: number;
      log?: (obj: object, msg: string) => void;
    },
  ) {
    this.startedAt = new Date(deps.now());
    this.lastSweep = deps.now();
  }

  start(): void {
    if (this.options.intervalMs <= 0 || this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.options.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One pass over all clinics; safe to call by hand (tests). */
  async tick(): Promise<number> {
    if (this.running || isMyDocPaused(this.deps.config.mydocPauseFile)) return 0;
    this.running = true;
    let processed = 0;
    try {
      const clinics = (await this.deps.registry.list()).filter(
        (c) => c.capabilities.events !== "unavailable",
      );
      for (const clinic of clinics) {
        try {
          processed += await this.syncClinic(clinic.id);
        } catch {
          this.options.log?.({ clinicId: clinic.id }, "sync failed");
        }
      }
      if (this.deps.now() - this.lastSweep >= SWEEP_EVERY_MS) {
        this.lastSweep = this.deps.now();
        for (const clinic of clinics) await this.waitlist.sweep(clinic.id).catch(() => undefined);
      }
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async syncClinic(clinicId: string): Promise<number> {
    const client = await this.deps.registry.client(clinicId);
    let last = await this.deps.storage.syncCursors.get(clinicId);
    let cursor: string | number | undefined;
    let processed = 0;

    for (let page = 0; page < MAX_PAGES_PER_TICK; page += 1) {
      const query =
        last === null
          ? { operation_date_from: formatMyDocDateTime(this.startedAt), limit: 100, cursor }
          : { id_from: last + 1, limit: 100, cursor };
      const res = await client.journalDataLog(query, PRIORITY.background);
      const entries = [...(res.data ?? [])].sort((a, b) => a.id - b.id);
      for (const entry of entries) {
        if (isMyDocPaused(this.deps.config.mydocPauseFile)) return processed;
        if (last !== null && entry.id <= last) continue;
        await this.handle(clinicId, entry);
        last = entry.id;
        await this.deps.storage.syncCursors.set(clinicId, last);
        processed += 1;
      }
      const pg = res.pagination as CursorPagination | null;
      if (!pg?.HasMore || pg.NextCursor === null || pg.NextCursor === undefined) break;
      cursor = pg.NextCursor;
    }
    return processed;
  }

  private async handle(clinicId: string, entry: MyDocJournalLogEntry): Promise<void> {
    const op = Number(entry.operation_type) as 14 | 15 | 16;
    if (
      ![JOURNAL_OPERATION.created, JOURNAL_OPERATION.updated, JOURNAL_OPERATION.deleted].includes(
        op,
      )
    )
      return;
    const d = entry.data[0] ?? {};
    const patientId = int(d.v1);
    const doctorId = int(d.v8);
    let day: string | null = null;
    let time: string | null = null;
    try {
      day = d.v2 !== null && d.v2 !== undefined ? normalizeMyDocDay(d.v2 as string | number) : null;
      const start = int(d.v3);
      time = start !== null ? secondsToHHMM(start) : null;
    } catch {
      // TODO(verify) the v2/v3 formats on the live API; the inbox line just has no date then
    }

    if (doctorId !== null) this.deps.directory.invalidateDoctorSlots(clinicId, doctorId);

    const targets = [
      ...(patientId !== null
        ? (await this.deps.storage.memberships.findByMyDocId(clinicId, "patient", patientId)).map(
            (m) => ({ userId: m.userId, role: "patient" as const }),
          )
        : []),
      ...(doctorId !== null
        ? (await this.deps.storage.memberships.findByMyDocId(clinicId, "doctor", doctorId)).map(
            (m) => ({ userId: m.userId, role: "doctor" as const }),
          )
        : []),
    ];
    for (const t of targets) {
      const text = INBOX_TEXTS[t.role][KIND[op]];
      await this.deps.notifications.deliver({
        id: randomUUID(),
        userId: t.userId,
        role: t.role,
        clinicId,
        kind: KIND[op],
        title: text.title,
        body: text.body,
        appointmentId: entry.jr_id,
        offerId: null,
        day,
        time,
        createdAt: new Date(this.deps.now()),
        readAt: null,
      });
    }

    if (
      (op === JOURNAL_OPERATION.deleted || op === JOURNAL_OPERATION.updated) &&
      doctorId !== null
    ) {
      const release =
        op === JOURNAL_OPERATION.deleted && day && time && entry.branch_id
          ? {
              branchId: entry.branch_id,
              day,
              time,
              at: new Date(Number(entry.operation_date) * 1000),
            }
          : undefined;
      await this.waitlist.onSlotFreed(clinicId, doctorId, day ?? undefined, release);
    }
  }
}
