import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  AppointmentResponseSchema,
  AvailabilityQuerySchema,
  AvailabilityResponseSchema,
  BookingDoctorsQuerySchema,
  BookingDoctorsResponseSchema,
  BookingServicesQuerySchema,
  BookingServicesResponseSchema,
  BranchStaffQuerySchema,
  BranchStaffResponseSchema,
  ClinicParamsSchema,
  ClinicsResponseSchema,
  FirstAppointmentBodySchema,
} from "@mydoc/shared";
import type { GatewayDeps } from "../http/context";
import { availability } from "../patient/appointments";
import {
  assertBookingClinic,
  bookingDoctors,
  bookingServices,
  branchStaff,
} from "../patient/catalog";
import { bookFirstVisit } from "../patient/firstVisit";
import { BookingRetryDescription, BookingWriteErrors, IdempotencyHeadersSchema } from "./patient";

const READ_LIMIT = { rateLimit: { max: 60, timeWindow: "1 minute" } };

/**
 * Booking without an account, from the first screen (ТЗ 2.4): the same public catalog as in the
 * cabinet and one action — book a first visit. Nothing here reads a patient's data: the guest
 * sees only the visit they have just booked, and never whether the IIN already had a card.
 */
export function registerPublicRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const now = () => new Date(deps.now());

  r.get(
    "/v1/public/clinics",
    {
      config: READ_LIMIT,
      schema: {
        tags: ["guest booking"],
        summary: "Клиники с онлайн-записью (без входа)",
        response: { 200: ClinicsResponseSchema },
      },
    },
    async () => {
      const records = await deps.registry.list();
      return deps.registry.publicList(
        records
          .filter((record) => record.capabilities.booking !== "unavailable")
          .map((record) => ({ record })),
      );
    },
  );

  r.get(
    "/v1/public/clinics/:clinicId/services",
    {
      config: READ_LIMIT,
      schema: {
        tags: ["guest booking"],
        summary: "Услуги для онлайн-записи (без входа)",
        params: ClinicParamsSchema,
        querystring: BookingServicesQuerySchema,
        response: { 200: BookingServicesResponseSchema },
      },
    },
    async (req) => {
      await assertBookingClinic(deps, req.params.clinicId);
      return bookingServices(deps, req.params.clinicId, req.query.branchId);
    },
  );

  r.get(
    "/v1/public/clinics/:clinicId/doctors",
    {
      config: READ_LIMIT,
      schema: {
        tags: ["guest booking"],
        summary: "Врачи по выбранным услугам (без входа)",
        params: ClinicParamsSchema,
        querystring: BookingDoctorsQuerySchema,
        response: { 200: BookingDoctorsResponseSchema },
      },
    },
    async (req) => {
      await assertBookingClinic(deps, req.params.clinicId);
      return bookingDoctors(deps, req.params.clinicId, req.query.branchId, req.query.serviceIds);
    },
  );

  r.get(
    "/v1/public/clinics/:clinicId/specialists",
    {
      config: READ_LIMIT,
      schema: {
        tags: ["guest booking"],
        summary: "Специальности и врачи филиала (без входа)",
        description:
          "Врачи, которых MyDoc предлагает для онлайн-услуг филиала, по зарегистрированной " +
          "должности. fetchedAt — когда шлюз прочитал данные; снимок старше 10 минут отдаётся, " +
          "пока идёт обновление, но не дольше часа.",
        params: ClinicParamsSchema,
        querystring: BranchStaffQuerySchema,
        response: { 200: BranchStaffResponseSchema },
      },
    },
    async (req) => {
      await assertBookingClinic(deps, req.params.clinicId);
      return branchStaff(deps, req.params.clinicId, req.query.branchId);
    },
  );

  r.get(
    "/v1/public/clinics/:clinicId/availability",
    {
      config: READ_LIMIT,
      schema: {
        tags: ["guest booking"],
        summary: "Свободное время врача (без входа)",
        params: ClinicParamsSchema,
        querystring: AvailabilityQuerySchema,
        response: { 200: AvailabilityResponseSchema },
      },
    },
    async (req) => {
      await assertBookingClinic(deps, req.params.clinicId);
      return availability(deps, req.params.clinicId, req.query, now());
    },
  );

  r.post(
    "/v1/public/clinics/:clinicId/first-appointment",
    {
      config: { rateLimit: { max: 5, timeWindow: "10 minutes" } },
      schema: {
        tags: ["guest booking"],
        summary: "Запись без аккаунта",
        description:
          "Сценарий Б POST /appointments с анкетой и согласием, cl_need_update=0. Ответ — только сама " +
          "запись. Ограничение: 5 записей за 10 минут с одного адреса. Idempotency-Key обязателен." +
          BookingRetryDescription,
        params: ClinicParamsSchema,
        headers: IdempotencyHeadersSchema,
        body: FirstAppointmentBodySchema,
        response: {
          200: AppointmentResponseSchema,
          201: AppointmentResponseSchema,
          ...BookingWriteErrors,
        },
      },
    },
    async (req, reply) => {
      await assertBookingClinic(deps, req.params.clinicId);
      const { appointment, replayed } = await bookFirstVisit(
        deps,
        { kind: "guest" },
        req.params.clinicId,
        req.body,
        req.headers["idempotency-key"],
        now(),
      );
      return reply.code(replayed ? 200 : 201).send({ appointment });
    },
  );
}
