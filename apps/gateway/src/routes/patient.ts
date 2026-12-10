import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  AppError,
  AppointmentParamsSchema,
  AppointmentResponseSchema,
  AppointmentsQuerySchema,
  AppointmentsResponseSchema,
  AvailabilityQuerySchema,
  AvailabilityResponseSchema,
  BookingDoctorsQuerySchema,
  BookingDoctorsResponseSchema,
  BookingServicesQuerySchema,
  BookingServicesResponseSchema,
  CancelAppointmentQuerySchema,
  ClinicParamsSchema,
  CreateAppointmentBodySchema,
  BonusesResponseSchema,
  PatientFilesResponseSchema,
  PatientProfileResponseSchema,
  PaymentsResponseSchema,
  RescheduleAppointmentBodySchema,
  VisitParamsSchema,
  VisitResponseSchema,
  VisitsResponseSchema,
} from "@mydoc/shared";
import { membershipOf, requireRole, type GatewayDeps } from "../http/context";
import {
  availability,
  cancelAppointment,
  createAppointment,
  listAppointments,
  rescheduleAppointment,
} from "../patient/appointments";
import {
  getBonuses,
  getVisit,
  listFiles,
  listPayments,
  listVisits,
  profile,
} from "../patient/records";

const secured = [{ bearerAuth: [] }];
const IdempotencyHeadersSchema = z.object({
  "idempotency-key": z
    .string()
    .min(8, "Idempotency-Key: от 8 символов")
    .max(100)
    .regex(/^[A-Za-z0-9_.:-]+$/),
});

/**
 * Patient cabinet (ТЗ п. 4). Rules on every route: active role = patient; the clinic must be one
 * where the patient's card was found at login; the MyDoc patient id comes from the session's
 * membership, never from the request (AGENTS.md §8.5).
 */
export function registerPatientRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const now = () => new Date(deps.now());

  /** Booking clinic must be connected and offer booking; the patient needs a card there. */
  const bookingMembership = async (req: Parameters<typeof requireRole>[0], clinicId: string) => {
    const auth = requireRole(req, "patient");
    const record = await deps.registry.get(clinicId);
    if (record.capabilities.booking === "unavailable") throw new AppError("CAPABILITY_UNAVAILABLE");
    return { auth, membership: await membershipOf(deps, auth, clinicId) };
  };

  r.get(
    "/v1/patient/clinics/:clinicId/services",
    {
      schema: {
        tags: ["patient: booking"],
        summary: "Услуги для онлайн-записи в филиале",
        description:
          "GET /bookingservices — только онлайн-услуги со свободными слотами. Кэш 5 мин.",
        security: secured,
        params: ClinicParamsSchema,
        querystring: BookingServicesQuerySchema,
        response: { 200: BookingServicesResponseSchema },
      },
    },
    async (req) => {
      await bookingMembership(req, req.params.clinicId);
      const res = await deps.directory.bookingServices(req.params.clinicId, req.query.branchId);
      const services = res.services
        .filter((s) => Number(s.branch_id) === req.query.branchId && Number(s.status) !== 0)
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
    },
  );

  r.get(
    "/v1/patient/clinics/:clinicId/doctors",
    {
      schema: {
        tags: ["patient: booking"],
        summary: "Врачи, оказывающие выбранные услуги",
        description: "GET /bookingstaff. Кэш 10 мин.",
        security: secured,
        params: ClinicParamsSchema,
        querystring: BookingDoctorsQuerySchema,
        response: { 200: BookingDoctorsResponseSchema },
      },
    },
    async (req) => {
      await bookingMembership(req, req.params.clinicId);
      const staff = await deps.directory.bookingStaff(
        req.params.clinicId,
        req.query.branchId,
        req.query.serviceIds,
      );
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
    },
  );

  r.get(
    "/v1/patient/clinics/:clinicId/availability",
    {
      schema: {
        tags: ["patient: booking"],
        summary: "Свободное время врача на дату",
        description:
          "GET /bookingavailability отдаёт окна; шлюз превращает их в время начала с шагом клиники, " +
          "чтобы приём целиком помещался в окно. Кэш 30 с, сбрасывается после записи, переноса и отмены.",
        security: secured,
        params: ClinicParamsSchema,
        querystring: AvailabilityQuerySchema,
        response: { 200: AvailabilityResponseSchema },
      },
    },
    async (req) => {
      await bookingMembership(req, req.params.clinicId);
      return availability(deps, req.params.clinicId, req.query, now());
    },
  );

  r.post(
    "/v1/patient/clinics/:clinicId/appointments",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["patient: booking"],
        summary: "Записаться (сохраняется в МИС)",
        description:
          "POST /appointments по карточке пациента (cl_id). Заголовок Idempotency-Key обязателен: " +
          "повтор с тем же ключом возвращает ту же запись, дубль не создаётся. При обрыве связи шлюз " +
          "не повторяет запрос вслепую, а ищет запись в /journal.",
        security: secured,
        params: ClinicParamsSchema,
        headers: IdempotencyHeadersSchema,
        body: CreateAppointmentBodySchema,
        response: { 200: AppointmentResponseSchema, 201: AppointmentResponseSchema },
      },
    },
    async (req, reply) => {
      const { auth, membership } = await bookingMembership(req, req.params.clinicId);
      const { appointment, replayed } = await createAppointment(
        deps,
        auth,
        membership,
        req.body,
        req.headers["idempotency-key"],
        now(),
      );
      return reply.code(replayed ? 200 : 201).send({ appointment });
    },
  );

  r.get(
    "/v1/patient/appointments",
    {
      schema: {
        tags: ["patient: appointments"],
        summary: "Мои записи во всех клиниках",
        description:
          "GET /journal?patient_id= в каждой клинике, где найдена карточка (параллельно, у каждой клиники " +
          "свой лимитер). Если клиника не ответила, она перечислена в unavailableClinics.",
        security: secured,
        querystring: AppointmentsQuerySchema,
        response: { 200: AppointmentsResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      let memberships = await deps.storage.memberships.listByUser(auth.user.id, "patient");
      if (req.query.clinicId) {
        memberships = [await membershipOf(deps, auth, req.query.clinicId)];
      }
      const { appointments, unavailable } = await listAppointments(
        deps,
        memberships,
        req.query.scope,
        now(),
      );
      const names = new Map((await deps.registry.list()).map((c) => [c.id, c.name]));
      return {
        appointments,
        unavailableClinics: unavailable.map((clinicId) => ({
          clinicId,
          clinicName: names.get(clinicId) ?? clinicId,
        })),
      };
    },
  );

  r.patch(
    "/v1/patient/clinics/:clinicId/appointments/:id",
    {
      schema: {
        tags: ["patient: appointments"],
        summary: "Перенести запись",
        description:
          "Проверяет, что запись принадлежит пациенту и ещё не поздно её менять, затем PATCH /appointments/{id}.",
        security: secured,
        params: AppointmentParamsSchema,
        body: RescheduleAppointmentBodySchema,
        response: { 200: AppointmentResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      const membership = await membershipOf(deps, auth, req.params.clinicId);
      const appointment = await rescheduleAppointment(
        deps,
        auth,
        membership,
        req.params.id,
        req.body,
        now(),
      );
      return { appointment };
    },
  );

  r.delete(
    "/v1/patient/clinics/:clinicId/appointments/:id",
    {
      schema: {
        tags: ["patient: appointments"],
        summary: "Отменить запись",
        description: "Мягкая отмена DELETE /appointments/{id}; повторный вызов безопасен.",
        security: secured,
        params: AppointmentParamsSchema,
        querystring: CancelAppointmentQuerySchema,
        response: { 200: AppointmentResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      const membership = await membershipOf(deps, auth, req.params.clinicId);
      const appointment = await cancelAppointment(
        deps,
        auth,
        membership,
        req.params.id,
        req.query.reason,
        now(),
      );
      return { appointment };
    },
  );

  r.get(
    "/v1/patient/clinics/:clinicId/visits",
    {
      schema: {
        tags: ["patient: medical record"],
        summary: "Приёмы с протоколами",
        description: "GET /patient-seeing?patient_id= — только чтение.",
        security: secured,
        params: ClinicParamsSchema,
        response: { 200: VisitsResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      const membership = await membershipOf(deps, auth, req.params.clinicId);
      return { visits: await listVisits(deps, membership) };
    },
  );

  r.get(
    "/v1/patient/clinics/:clinicId/visits/:id",
    {
      schema: {
        tags: ["patient: medical record"],
        summary: "Протокол приёма",
        description: "Группы протокола из /patient-seeing как обычный текст (без HTML).",
        security: secured,
        params: VisitParamsSchema,
        response: { 200: VisitResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      const membership = await membershipOf(deps, auth, req.params.clinicId);
      return { visit: await getVisit(deps, membership, req.params.id) };
    },
  );

  r.get(
    "/v1/patient/clinics/:clinicId/payments",
    {
      schema: {
        tags: ["patient: payments"],
        summary: "Платежи и чеки в клинике",
        description:
          "GET /journalpayments?client_id= и /paymentchecks?patient_id= — отдельно по каждой клинике. " +
          "Онлайн-оплата Kaspi/WebKassa требует метода API MyDoc, которого пока нет.",
        security: secured,
        params: ClinicParamsSchema,
        response: { 200: PaymentsResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      const membership = await membershipOf(deps, auth, req.params.clinicId);
      return listPayments(deps, membership);
    },
  );

  r.get(
    "/v1/patient/clinics/:clinicId/files",
    {
      schema: {
        tags: ["patient: medical record"],
        summary: "Документы, анализы, фото и видео исследований",
        description:
          "ТЗ 4.6–4.8, 6. В API MyDoc таких методов нет: демо-клиники отвечают через предлагаемые " +
          "методы (mode=demo), настоящие — CAPABILITY_UNAVAILABLE. Файлы остаются в МИС, шлюз их не хранит.",
        security: secured,
        params: ClinicParamsSchema,
        response: { 200: PatientFilesResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      return listFiles(deps, await membershipOf(deps, auth, req.params.clinicId));
    },
  );

  r.get(
    "/v1/patient/clinics/:clinicId/bonuses",
    {
      schema: {
        tags: ["patient: payments"],
        summary: "Бонусы в клинике",
        description: "ТЗ 4.9 — отдельно по каждой клинике. Метода в API MyDoc нет (демо).",
        security: secured,
        params: ClinicParamsSchema,
        response: { 200: BonusesResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      return getBonuses(deps, await membershipOf(deps, auth, req.params.clinicId));
    },
  );

  r.get(
    "/v1/patient/profile",
    {
      schema: {
        tags: ["patient"],
        summary: "Мои данные в клиниках",
        description:
          "ТЗ 4.1: карточка пациента в каждой клинике (GET /patients?id=). Только просмотр: метода " +
          "правки карточки в API MyDoc нет — изменения вносит регистратура. ИИН маскируется.",
        security: secured,
        response: { 200: PatientProfileResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      return profile(deps, await deps.storage.memberships.listByUser(auth.user.id, "patient"));
    },
  );
}
