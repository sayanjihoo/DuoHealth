import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  CreateDocumentBodySchema,
  DoctorDocumentParamsSchema,
  DoctorDocumentResponseSchema,
  UpdateDocumentBodySchema,
  VisitDocumentsResponseSchema,
  DoctorAppointmentParamsSchema,
  DoctorAppointmentResponseSchema,
  DoctorClinicParamsSchema,
  DoctorPatientParamsSchema,
  PatientHistoryResponseSchema,
  ProtocolResponseSchema,
  SaveProtocolBodySchema,
  ScheduleQuerySchema,
  ScheduleResponseSchema,
  TemplateResponseSchema,
  TemplatesResponseSchema,
  VisitStatusBodySchema,
} from "@mydoc/shared";
import {
  appointmentDetails,
  getProtocol,
  getTemplate,
  listTemplates,
  patientHistory,
  saveProtocol,
  schedule,
  setVisitStatus,
} from "../doctor/service";
import { createDocument, updateDocument, visitDocuments } from "../doctor/documents";
import { membershipOf, requireRole, type GatewayDeps } from "../http/context";

const secured = [{ bearerAuth: [] }];

/**
 * Doctor cabinet (ТЗ п. 5). Every route: active role = doctor; the clinic must be in the doctor's
 * access; the MyDoc user id comes from the session; visits and patients are checked against it.
 */
export function registerDoctorRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const now = () => new Date(deps.now());
  const doctorIn = async (req: Parameters<typeof requireRole>[0], clinicId: string) => {
    const auth = requireRole(req, "doctor");
    return { auth, membership: await membershipOf(deps, auth, clinicId) };
  };

  r.get(
    "/v1/doctor/clinics/:clinicId/schedule",
    {
      schema: {
        tags: ["doctor"],
        summary: "Расписание врача на день",
        description:
          "GET /journal?master_id=&day= — только записи этого врача и только в филиалах его доступа.",
        security: secured,
        params: DoctorClinicParamsSchema,
        querystring: ScheduleQuerySchema,
        response: { 200: ScheduleResponseSchema },
      },
    },
    async (req) => {
      const { membership } = await doctorIn(req, req.params.clinicId);
      return schedule(deps, membership, req.query.date, req.query.branchId, now());
    },
  );

  r.get(
    "/v1/doctor/clinics/:clinicId/appointments/:id",
    {
      schema: {
        tags: ["doctor"],
        summary: "Запись в расписании врача",
        security: secured,
        params: DoctorAppointmentParamsSchema,
        response: { 200: DoctorAppointmentResponseSchema },
      },
    },
    async (req) => {
      const { membership } = await doctorIn(req, req.params.clinicId);
      return { appointment: await appointmentDetails(deps, membership, req.params.id, now()) };
    },
  );

  r.put(
    "/v1/doctor/clinics/:clinicId/appointments/:id/status",
    {
      schema: {
        tags: ["doctor"],
        summary: "Отметить: пациент пришёл / не пришёл",
        description:
          "ТЗ 5.6. В API MyDoc нет метода смены статуса (PATCH /appointments меняет только время, " +
          "врача и услуги) — работает в демо-клиниках через предлагаемый метод.",
        security: secured,
        params: DoctorAppointmentParamsSchema,
        body: VisitStatusBodySchema,
        response: { 200: DoctorAppointmentResponseSchema },
      },
    },
    async (req) => {
      const { auth, membership } = await doctorIn(req, req.params.clinicId);
      const appointment = await setVisitStatus(
        deps,
        auth,
        membership,
        req.params.id,
        req.body.status,
        now(),
      );
      return { appointment };
    },
  );

  r.get(
    "/v1/doctor/clinics/:clinicId/patients/:patientId/history",
    {
      schema: {
        tags: ["doctor"],
        summary: "Карточка пациента и история обращений",
        description:
          "Только пациенты, у которых есть запись к этому врачу в этой клинике. История — в пределах " +
          "клиники: /patients, /patientseeing, /journal. ИИН маскируется.",
        security: secured,
        params: DoctorPatientParamsSchema,
        response: { 200: PatientHistoryResponseSchema },
      },
    },
    async (req) => {
      const { membership } = await doctorIn(req, req.params.clinicId);
      return patientHistory(deps, membership, req.params.patientId, now());
    },
  );

  r.get(
    "/v1/doctor/clinics/:clinicId/protocol-templates",
    {
      schema: {
        tags: ["doctor: protocols"],
        summary: "Шаблоны протоколов клиники",
        description: "Предлагаемый метод (в API MyDoc нет) — только демо-клиники.",
        security: secured,
        params: DoctorClinicParamsSchema,
        response: { 200: TemplatesResponseSchema },
      },
    },
    async (req) => {
      const { membership } = await doctorIn(req, req.params.clinicId);
      return listTemplates(deps, membership);
    },
  );

  r.get(
    "/v1/doctor/clinics/:clinicId/protocol-templates/:id",
    {
      schema: {
        tags: ["doctor: protocols"],
        summary: "Шаблон: разделы, поля, обязательность",
        security: secured,
        params: z.object({
          clinicId: DoctorClinicParamsSchema.shape.clinicId,
          id: z.coerce.number().int().positive(),
        }),
        response: { 200: TemplateResponseSchema },
      },
    },
    async (req) => {
      const { membership } = await doctorIn(req, req.params.clinicId);
      return { template: await getTemplate(deps, membership, req.params.id) };
    },
  );

  r.get(
    "/v1/doctor/clinics/:clinicId/appointments/:id/protocol",
    {
      schema: {
        tags: ["doctor: protocols"],
        summary: "Протокол приёма (если уже сохранён)",
        security: secured,
        params: DoctorAppointmentParamsSchema,
        response: { 200: ProtocolResponseSchema },
      },
    },
    async (req) => {
      const { membership } = await doctorIn(req, req.params.clinicId);
      return { protocol: await getProtocol(deps, membership, req.params.id) };
    },
  );

  r.put(
    "/v1/doctor/clinics/:clinicId/appointments/:id/protocol",
    {
      schema: {
        tags: ["doctor: protocols"],
        summary: "Сохранить протокол (черновик или итоговый)",
        description:
          "Значения проверяются по шаблону: типы, варианты, обязательные поля (для final). Повторное " +
          "сохранение заменяет протокол этого приёма. Итог виден пациенту в медкарте (/patientseeing).",
        security: secured,
        params: DoctorAppointmentParamsSchema,
        body: SaveProtocolBodySchema,
        response: { 200: ProtocolResponseSchema },
      },
    },
    async (req) => {
      const { auth, membership } = await doctorIn(req, req.params.clinicId);
      return { protocol: await saveProtocol(deps, auth, membership, req.params.id, req.body) };
    },
  );

  r.get(
    "/v1/doctor/clinics/:clinicId/appointments/:id/documents",
    {
      schema: {
        tags: ["doctor: documents"],
        summary: "Документы приёма и подпись врача",
        description:
          "ТЗ 5.10. Справки и другие документы по шаблонам клиники, плюс PNG подписи врача и печати " +
          "клиники, загруженные в МИС. Предлагаемый метод (в API MyDoc нет) — только демо-клиники.",
        security: secured,
        params: DoctorAppointmentParamsSchema,
        response: { 200: VisitDocumentsResponseSchema },
      },
    },
    async (req) => {
      const { membership } = await doctorIn(req, req.params.clinicId);
      return visitDocuments(deps, membership, req.params.id);
    },
  );

  r.post(
    "/v1/doctor/clinics/:clinicId/appointments/:id/documents",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        tags: ["doctor: documents"],
        summary: "Создать документ: черновик или сразу подписать",
        description:
          "Значения проверяются по шаблону (для подписи — все обязательные поля). Подпись ставит PNG " +
          "подписи и печати из МИС; подписанный документ виден пациенту и больше не меняется. " +
          "clientRef — ключ повтора: тот же ключ вернёт уже созданный документ.",
        security: secured,
        params: DoctorAppointmentParamsSchema,
        body: CreateDocumentBodySchema,
        response: { 200: DoctorDocumentResponseSchema },
      },
    },
    async (req) => {
      const { auth, membership } = await doctorIn(req, req.params.clinicId);
      return {
        document: await createDocument(deps, auth, membership, req.params.id, req.body),
      };
    },
  );

  r.put(
    "/v1/doctor/clinics/:clinicId/appointments/:id/documents/:documentId",
    {
      schema: {
        tags: ["doctor: documents"],
        summary: "Изменить черновик или подписать его",
        description: "Только автор, только черновик: подписанный документ изменить нельзя (409).",
        security: secured,
        params: DoctorDocumentParamsSchema,
        body: UpdateDocumentBodySchema,
        response: { 200: DoctorDocumentResponseSchema },
      },
    },
    async (req) => {
      const { auth, membership } = await doctorIn(req, req.params.clinicId);
      return {
        document: await updateDocument(
          deps,
          auth,
          membership,
          req.params.id,
          req.params.documentId,
          req.body,
        ),
      };
    },
  );
}
