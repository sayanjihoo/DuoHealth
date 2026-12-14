import { PRIORITY } from "@mydoc/mydoc-client";
import {
  AppError,
  type BookingDoctorsResponse,
  type BookingServicesResponse,
  type BranchStaffDoctor,
  type BranchStaffResponse,
} from "@mydoc/shared";
import type { GatewayDeps } from "../http/context";

/**
 * What a clinic offers for online booking. Public clinic data (services, prices, doctors), so it
 * needs no card in the clinic: a patient on the first visit and a guest see the same catalog.
 */
export async function assertBookingClinic(deps: GatewayDeps, clinicId: string): Promise<void> {
  const record = await deps.registry.get(clinicId);
  if (record.capabilities.booking === "unavailable") throw new AppError("CAPABILITY_UNAVAILABLE");
}

/** GET /bookingservices → online services of the branch, grouped by the categories in use. */
export async function bookingServices(
  deps: GatewayDeps,
  clinicId: string,
  branchId: number,
): Promise<BookingServicesResponse> {
  const res = await deps.directory.bookingServices(clinicId, branchId);
  const services = res.services
    .filter((s) => Number(s.branch_id) === branchId && Number(s.status) !== 0)
    .map((s) => ({
      id: s.id,
      categoryId: s.cat_id,
      name: s.name,
      cost: Number(s.cost) || 0,
      minCost: Number(s.minCost ?? s.cost) || 0,
      maxCost: Number(s.maxCost ?? s.cost) || 0,
      durationMin: Math.round((Number(s.duration) || 0) / 60),
      firstDate: s.first_date ? s.first_date.slice(0, 10) : null,
    }));
  const used = new Set(services.map((s) => s.categoryId));
  return {
    categories: res.categories
      .filter((c) => used.has(c.id))
      .map((c) => ({ id: c.id, name: c.name })),
    services,
  };
}

/** GET /bookingstaff → doctors who provide all the chosen services in the branch. */
export async function bookingDoctors(
  deps: GatewayDeps,
  clinicId: string,
  branchId: number,
  serviceIds: number[],
): Promise<BookingDoctorsResponse> {
  const staff = await deps.directory.bookingStaff(clinicId, branchId, serviceIds);
  return {
    doctors: [...staff]
      .sort((a, b) => a.sort - b.sort || a.fullname.localeCompare(b.fullname, "ru"))
      .map((d) => ({
        id: d.id,
        name: d.fullname,
        position: d.position,
        photo: d.photo,
        rating: d.rating,
        reviewsCount: Number(d.reviews_count) || 0,
        cost: Number(d.cost) || 0,
        durationMin: Math.round((Number(d.duration) || 0) / 60),
      })),
  };
}

/**
 * Specialists of a branch for the catalog: every doctor MyDoc offers for any online service of
 * the branch (/bookingstaff per service), grouped by the position registered for them
 * (/userpositions → /positions; the booking card's position when none is registered). Nothing is
 * invented: a doctor appears only if MyDoc returned them for a service of this branch.
 */
export async function branchStaff(
  deps: GatewayDeps,
  clinicId: string,
  branchId: number,
): Promise<BranchStaffResponse> {
  const record = await deps.registry.get(clinicId);
  // Only a branch the clinic's token opens: an arbitrary id never starts N MyDoc reads.
  const branches = await deps.registry.branches(clinicId);
  if (!branches.some((b) => b.id === branchId)) throw new AppError("NOT_FOUND");
  return deps.directory.branchStaff(clinicId, branchId, async () => {
    const catalog = await bookingServices(deps, clinicId, branchId);
    const doctors = new Map<number, BranchStaffDoctor & { bookingPosition: string | null }>();
    let complete = true;
    for (const service of catalog.services) {
      // Sequential and at normal priority: a person choosing a time is served first.
      const staff = await deps.directory
        .bookingStaff(clinicId, branchId, [service.id], PRIORITY.normal)
        .catch(() => null);
      if (!staff) {
        complete = false;
        continue;
      }
      for (const d of staff) {
        const entry = doctors.get(d.id) ?? {
          id: d.id,
          name: d.fullname,
          photo: d.photo,
          rating: d.rating,
          services: [],
          bookingPosition: d.position,
        };
        entry.services.push({
          id: service.id,
          name: service.name,
          durationMin: service.durationMin,
        });
        doctors.set(d.id, entry);
      }
    }
    const registered = await deps.directory
      .registeredPositions(clinicId)
      .catch(() => new Map<number, string>());
    const groups = new Map<string | null, BranchStaffDoctor[]>();
    for (const { bookingPosition, ...doctor } of doctors.values()) {
      const name = registered.get(doctor.id) ?? bookingPosition ?? null;
      groups.set(name, [...(groups.get(name) ?? []), doctor]);
    }
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "ru");
    return {
      source: record.source,
      fetchedAt: new Date(deps.now()).toISOString(),
      complete,
      specialties: [...groups]
        .map(([name, list]) => ({
          name,
          doctors: list.map((d) => ({ ...d, services: d.services.sort(byName) })).sort(byName),
        }))
        // Named specialties alphabetically; doctors without a registered position last.
        .sort((a, b) =>
          a.name === null ? 1 : b.name === null ? -1 : a.name.localeCompare(b.name, "ru"),
        ),
    };
  });
}
