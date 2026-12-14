import { PRIORITY, type Priority } from "@mydoc/mydoc-client";
import type {
  BookingAvailabilityResult,
  BookingServicesResult,
  MyDocBookingStaff,
  MyDocPatient,
} from "@mydoc/mydoc-client";
import type { BranchStaffResponse, DoctorRef, Place } from "@mydoc/shared";
import { TtlCache } from "../lib/cache";
import type { ClinicRegistry } from "./registry";

const MIN = 60_000;

/** TTLs from AGENTS.md §8.6. Patient data (journal, visits, payments) is never cached. */
export const TTL = {
  users: 60 * MIN,
  positions: 60 * MIN,
  services: 10 * MIN,
  bookingServices: 5 * MIN,
  bookingStaff: 10 * MIN,
  slots: 30_000,
  /** Name, birth date and sex for the doctor's schedule — no medical data, memory only */
  patientBrief: 10 * MIN,
  /** Specialists of a branch: fresh for 10 min, then served while a refresh runs, up to 1 h. */
  branchStaff: 10 * MIN,
  branchStaffStale: 60 * MIN,
} as const;

export type PatientBrief = Pick<MyDocPatient, "id" | "fio" | "dob" | "sex">;

export interface ServiceInfo {
  name: string;
  cost: number;
  durationSec: number;
}

/**
 * Reference data of a clinic that turns MyDoc ids into names: doctors, their positions, services,
 * branches. Every cache key starts with the clinic id, so clinics never mix (ТЗ 3.3). Reads use
 * normal priority; booking reads are interactive (a person is waiting).
 */
export class ClinicDirectory {
  private readonly users = new TtlCache<Map<number, string>>(100);
  private readonly positions = new TtlCache<Map<number, string>>(100);
  private readonly services: TtlCache<Map<number, ServiceInfo>>;
  private readonly recentServices: TtlCache<Map<number, ServiceInfo>>;
  private readonly bookingServicesCache = new TtlCache<BookingServicesResult>(500);
  private readonly bookingStaffCache = new TtlCache<MyDocBookingStaff[]>(500);
  private readonly slots = new TtlCache<BookingAvailabilityResult>(2000);
  private readonly patients = new TtlCache<PatientBrief | null>(5000);
  private readonly branchStaffFresh: TtlCache<BranchStaffResponse>;
  private readonly branchStaffLast: TtlCache<BranchStaffResponse>;

  constructor(
    private readonly registry: ClinicRegistry,
    now: () => number = Date.now,
  ) {
    this.services = new TtlCache(100, now);
    this.recentServices = new TtlCache(100, now);
    this.branchStaffFresh = new TtlCache(200, now);
    this.branchStaffLast = new TtlCache(200, now);
  }

  private userNames(clinicId: string): Promise<Map<number, string>> {
    return this.users.getOrLoad(clinicId, TTL.users, async () => {
      const client = await this.registry.client(clinicId);
      const res = await client.users({}, PRIORITY.normal);
      return new Map(res.items.map((u) => [u.id, u.fullname]));
    });
  }

  /** userId → first position name (MyDoc: /userpositions + /positions). */
  private userPositions(clinicId: string): Promise<Map<number, string>> {
    return this.positions.getOrLoad(clinicId, TTL.positions, async () => {
      const client = await this.registry.client(clinicId);
      const [positions, links] = await Promise.all([
        client.positions({}, PRIORITY.normal),
        client.userPositions({}, PRIORITY.normal),
      ]);
      const names = new Map(positions.items.map((p) => [p.id, p.name]));
      const result = new Map<number, string>();
      for (const link of links.items) {
        const name = names.get(link.pos_id);
        if (name && !result.has(link.user_id)) result.set(link.user_id, name);
      }
      return result;
    });
  }

  async doctors(clinicId: string, ids: number[]): Promise<Map<number, DoctorRef>> {
    const [names, positions] = await Promise.all([
      this.userNames(clinicId),
      this.userPositions(clinicId).catch(() => new Map<number, string>()),
    ]);
    return new Map(
      ids.map((id) => [
        id,
        { id, name: names.get(id) ?? `Врач №${id}`, position: positions.get(id) ?? null },
      ]),
    );
  }

  async doctor(clinicId: string, id: number): Promise<DoctorRef> {
    return (await this.doctors(clinicId, [id])).get(id)!;
  }

  /** A list can show the visit as soon as the doctor name is available. Detailed doctor views load positions on demand. */
  async doctorSummary(clinicId: string, id: number): Promise<DoctorRef> {
    const names = await this.userNames(clinicId);
    return {
      id,
      name: names.get(id) ?? `Врач №${id}`,
      position: this.positions.get(clinicId)?.get(id) ?? null,
    };
  }

  /** All services of the clinic (also those not offered online) — to name journal details. */
  serviceMap(clinicId: string): Promise<Map<number, ServiceInfo>> {
    return this.services.getOrLoad(clinicId, TTL.services, async () => {
      const client = await this.registry.client(clinicId);
      const res = await client.services({}, PRIORITY.normal);
      const services = new Map(
        res.items.map((s) => [
          s.id,
          { name: s.name, cost: Number(s.cost) || 0, durationSec: Number(s.duration) || 0 },
        ]),
      );
      this.recentServices.set(clinicId, services, 2 * TTL.services);
      return services;
    });
  }

  /** Summary names can briefly use the last public directory while it refreshes in the background.
   * The appointment's cost, status, and time come from the current journal in all views. */
  summaryServiceMap(clinicId: string): Promise<Map<number, ServiceInfo>> {
    const pending = this.serviceMap(clinicId);
    const recent = this.cachedServiceMap(clinicId);
    if (!recent) return pending;
    void pending.catch(() => undefined);
    return Promise.resolve(recent);
  }

  cachedServiceMap(clinicId: string): Map<number, ServiceInfo> | undefined {
    return this.recentServices.get(clinicId);
  }

  async place(clinicId: string, branchId: number): Promise<Place> {
    const record = await this.registry.get(clinicId);
    const branches = await this.registry.branches(clinicId).catch(() => []);
    const branch = branches.find((b) => b.id === branchId);
    return {
      clinicId,
      clinicName: record.name,
      source: record.source,
      branchId,
      branchName: branch?.shortName ?? branch?.name ?? `Филиал №${branchId}`,
      branchAddress: branch?.address ?? record.branchesMeta[String(branchId)]?.address ?? null,
    };
  }

  bookingServices(clinicId: string, branchId: number): Promise<BookingServicesResult> {
    return this.bookingServicesCache.getOrLoad(
      `${clinicId}:${branchId}`,
      TTL.bookingServices,
      async () => (await this.registry.client(clinicId)).bookingServices({ branch_id: branchId }),
    );
  }

  bookingStaff(
    clinicId: string,
    branchId: number,
    serviceIds: number[],
    priority: Priority = PRIORITY.interactive,
  ): Promise<MyDocBookingStaff[]> {
    const csv = [...serviceIds].sort((a, b) => a - b).join(",");
    return this.bookingStaffCache.getOrLoad(
      `${clinicId}:${branchId}:${csv}`,
      TTL.bookingStaff,
      async () =>
        (await this.registry.client(clinicId)).bookingStaff(
          { branch_id: branchId, service_ids: csv },
          priority,
        ),
    );
  }

  /** Clinic-wide userId → registered position names (the branch can be any of the doctor's). */
  async registeredPositions(clinicId: string): Promise<Map<number, string>> {
    return this.userPositions(clinicId);
  }

  /**
   * Specialists of a branch, built by `build` from MyDoc reads. A snapshot older than 10 min is
   * still returned (with its own fetchedAt, so the app shows its age) while one refresh runs;
   * after 1 h the caller waits for fresh data.
   */
  async branchStaff(
    clinicId: string,
    branchId: number,
    build: () => Promise<BranchStaffResponse>,
  ): Promise<BranchStaffResponse> {
    const key = `${clinicId}:${branchId}`;
    const load = async () => {
      const value = await this.branchStaffFresh.getOrLoad(key, TTL.branchStaff, build);
      // An incomplete read is shown once but not kept: the next request reads MyDoc again.
      if (value.complete) this.branchStaffLast.set(key, value, TTL.branchStaffStale);
      else this.branchStaffFresh.delete(key);
      return value;
    };
    const fresh = this.branchStaffFresh.get(key);
    if (fresh) return fresh;
    const last = this.branchStaffLast.get(key);
    if (!last) return load();
    void load().catch(() => undefined);
    return last;
  }

  /** Free windows; 30 s cache, dropped for the doctor after every booking change. */
  availability(
    clinicId: string,
    branchId: number,
    serviceIds: number[],
    doctorId: number,
    date: string | undefined,
  ): Promise<BookingAvailabilityResult> {
    const csv = [...serviceIds].sort((a, b) => a - b).join(",");
    return this.slots.getOrLoad(
      `${clinicId}:${doctorId}:${branchId}:${csv}:${date ?? "first"}`,
      TTL.slots,
      async () =>
        (await this.registry.client(clinicId)).bookingAvailability({
          branch_id: branchId,
          service_ids: csv,
          staff_id: doctorId,
          ...(date ? { datetime: date } : {}),
        }),
    );
  }

  /**
   * Name, birth date and sex of patients in a schedule. MyDoc /patients filters by one id, so a
   * day of N visits costs N requests on the first open; the short cache keeps re-opening fast.
   * Phone, IIN and medical data are not cached.
   */
  async patientBriefs(clinicId: string, ids: number[]): Promise<Map<number, PatientBrief>> {
    const unique = [...new Set(ids)];
    const client = await this.registry.client(clinicId);
    const loaded = await Promise.all(
      unique.map((id) =>
        this.patients
          .getOrLoad(`${clinicId}:${id}`, TTL.patientBrief, async () => {
            const res = await client.patients(
              { id, limit: 5 },
              { maxPages: 1, priority: PRIORITY.interactive },
            );
            const p = res.items.find((x) => x.id === id);
            return p ? { id: p.id, fio: p.fio, dob: p.dob, sex: p.sex } : null;
          })
          .catch(() => null),
      ),
    );
    return new Map(loaded.filter((p): p is PatientBrief => p !== null).map((p) => [p.id, p]));
  }

  /**
   * Loads names of doctors and services of every clinic at startup, so the first
   * patient does not wait for them behind the 1 request / 2 s limit.
   */
  async warmUp(clinicIds: string[]): Promise<void> {
    await Promise.allSettled(
      clinicIds.map(async (id) => {
        await Promise.all([this.serviceMap(id), this.userNames(id)]);
      }),
    );
  }

  /** After a booking, reschedule or cancel: free time of this doctor has changed. */
  invalidateDoctorSlots(clinicId: string, doctorId: number): void {
    this.slots.deletePrefix(`${clinicId}:${doctorId}:`);
    // bookingservices carries slots_count / first_date of the branch
    this.bookingServicesCache.deletePrefix(`${clinicId}:`);
    // Who works in a branch does not change with a booking: the staff snapshot stays.
  }
}
