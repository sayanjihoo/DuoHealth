import { AppError, type BookingDoctorsResponse, type BookingServicesResponse } from "@mydoc/shared";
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
