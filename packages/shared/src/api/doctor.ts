import { z } from "zod";
import { ClinicIdSchema } from "./me";
import { AppointmentStatusSchema, DoctorRefSchema, PlaceSchema } from "./patient";

/**
 * Doctor API of the gateway (ТЗ п. 5). Everything is limited to the clinics and branches of the
 * doctor's access; the MyDoc user (master) id always comes from the session.
 */

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Дата в формате ГГГГ-ММ-ДД");
const Time = z.string().regex(/^\d{2}:\d{2}$/);
const Id = z.coerce.number().int().positive();

export const DoctorClinicParamsSchema = z.object({ clinicId: ClinicIdSchema });
export const DoctorAppointmentParamsSchema = z.object({ clinicId: ClinicIdSchema, id: Id });
export const DoctorPatientParamsSchema = z.object({ clinicId: ClinicIdSchema, patientId: Id });

export const ScheduleQuerySchema = z.object({
  date: Day,
  /** Omitted — every branch of the doctor's access in this clinic. */
  branchId: Id.optional(),
});

export const PatientRefSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  age: z.number().int().nullable(),
  sex: z.enum(["male", "female"]).nullable(),
});
export type PatientRef = z.infer<typeof PatientRefSchema>;

export const ScheduleItemSchema = z.object({
  id: z.number().int(),
  place: PlaceSchema,
  day: Day,
  timeFrom: Time,
  timeTo: Time,
  durationMin: z.number().int(),
  services: z.array(z.object({ id: z.number().int(), name: z.string() })),
  patient: PatientRefSchema,
  status: AppointmentStatusSchema,
  /** Booked through the app (journal reg_from) — shows that the visit came from the API. */
  fromApp: z.boolean(),
});
export type ScheduleItem = z.infer<typeof ScheduleItemSchema>;

export const ScheduleResponseSchema = z.object({
  date: Day,
  doctor: DoctorRefSchema,
  items: z.array(ScheduleItemSchema),
});
export type ScheduleResponse = z.infer<typeof ScheduleResponseSchema>;

export const DoctorAppointmentSchema = ScheduleItemSchema.extend({
  comment: z.string().nullable(),
  /** What the doctor may do now (server decides; the app only hides buttons). */
  actions: z.object({
    setStatus: z.boolean(),
    protocol: z.enum(["edit", "view", "unavailable"]),
    /** ТЗ 5.10: certificates and other documents of this visit. */
    documents: z.enum(["edit", "view", "unavailable"]),
  }),
});
export type DoctorAppointment = z.infer<typeof DoctorAppointmentSchema>;
export const DoctorAppointmentResponseSchema = z.object({ appointment: DoctorAppointmentSchema });

export const VisitStatusBodySchema = z.object({ status: z.enum(["came", "noShow", "waiting"]) });

// ---------- patient card and history (ТЗ 5.3–5.5) ----------

export const PatientCardSchema = PatientRefSchema.extend({
  birthDate: Day.nullable(),
  phone: z.string().nullable(),
  /** Masked: ••••••••1234 */
  iinMasked: z.string().nullable(),
  clinicId: ClinicIdSchema,
});
export type PatientCard = z.infer<typeof PatientCardSchema>;

export const HistoryVisitSchema = z.object({
  id: z.number().int(),
  place: PlaceSchema,
  day: Day,
  time: Time,
  doctor: DoctorRefSchema,
  groups: z.array(z.object({ title: z.string(), text: z.string() })),
});
export type HistoryVisit = z.infer<typeof HistoryVisitSchema>;

export const HistoryAppointmentSchema = z.object({
  id: z.number().int(),
  place: PlaceSchema,
  day: Day,
  timeFrom: Time,
  doctor: DoctorRefSchema,
  services: z.array(z.string()),
  status: AppointmentStatusSchema,
});
export type HistoryAppointment = z.infer<typeof HistoryAppointmentSchema>;

export const PatientHistoryResponseSchema = z.object({
  patient: PatientCardSchema,
  visits: z.array(HistoryVisitSchema),
  appointments: z.array(HistoryAppointmentSchema),
});
export type PatientHistoryResponse = z.infer<typeof PatientHistoryResponseSchema>;

// ---------- protocol templates and protocols (ТЗ 5.7–5.9) ----------

export const TemplateFieldSchema = z.object({
  id: z.string(),
  label: z.string(),
  type: z.enum(["text", "textarea", "number", "select", "multiselect", "checkbox", "date"]),
  required: z.boolean(),
  options: z.array(z.string()).optional(),
  default: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  hint: z.string().optional(),
  unit: z.string().optional(),
});
export type TemplateField = z.infer<typeof TemplateFieldSchema>;

export const ProtocolTemplateSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  kind: z.string(),
  sections: z.array(
    z.object({ id: z.string(), title: z.string(), fields: z.array(TemplateFieldSchema) }),
  ),
});
export type ProtocolTemplate = z.infer<typeof ProtocolTemplateSchema>;

export const TemplatesResponseSchema = z.object({
  templates: z.array(z.object({ id: z.number().int(), name: z.string(), kind: z.string() })),
  /**
   * demo — templates of the demo MIS; draft — DuoHealth templates for a live clinic: MyDoc has no
   * template or protocol method yet, so protocols stay drafts in DuoHealth and never reach MyDoc.
   */
  mode: z.enum(["live", "demo", "draft"]),
});
export const TemplateResponseSchema = z.object({ template: ProtocolTemplateSchema });

export const FieldValueSchema = z.union([
  z.string().max(5000),
  z.number(),
  z.boolean(),
  z.array(z.string().max(200)).max(50),
  z.null(),
]);
export const ProtocolValuesSchema = z.record(z.string().max(64), FieldValueSchema);

export const ProtocolSchema = z.object({
  appointmentId: z.number().int(),
  templateId: z.number().int(),
  status: z.enum(["draft", "final"]),
  values: ProtocolValuesSchema,
  updatedAt: z.string(),
  /** draft — kept in DuoHealth only (not sent to MyDoc: no API method yet), never shown to the patient */
  mode: z.enum(["live", "demo", "draft"]),
});
export type Protocol = z.infer<typeof ProtocolSchema>;
export const ProtocolResponseSchema = z.object({ protocol: ProtocolSchema.nullable() });

export const SaveProtocolBodySchema = z.object({
  templateId: z.number().int().positive(),
  values: ProtocolValuesSchema,
  status: z.enum(["draft", "final"]),
});
export type SaveProtocolBody = z.infer<typeof SaveProtocolBodySchema>;

// ---------- documents of the doctor (ТЗ 5.10) ----------

export const DoctorDocumentSchema = z.object({
  id: z.number().int(),
  appointmentId: z.number().int(),
  templateId: z.number().int(),
  title: z.string(),
  kind: z.string(),
  status: z.enum(["draft", "signed"]),
  values: ProtocolValuesSchema,
  updatedAt: z.string(),
  signedAt: z.string().nullable(),
  /** File in the MIS; the signed one carries the signature and seal PNGs. */
  url: z.string().nullable(),
  mode: z.enum(["live", "demo"]),
});
export type DoctorDocument = z.infer<typeof DoctorDocumentSchema>;

export const SignatureSchema = z.object({
  /** PNG of the doctor's signature uploaded to the MIS; null — not uploaded yet. */
  signatureUrl: z.string().nullable(),
  /** PNG of the clinic's seal uploaded to the MIS; null — not uploaded yet. */
  stampUrl: z.string().nullable(),
});
export type Signature = z.infer<typeof SignatureSchema>;

export const VisitDocumentsResponseSchema = z.object({
  documents: z.array(DoctorDocumentSchema),
  signature: SignatureSchema,
  mode: z.enum(["live", "demo"]),
});
export type VisitDocumentsResponse = z.infer<typeof VisitDocumentsResponseSchema>;

export const DoctorDocumentResponseSchema = z.object({ document: DoctorDocumentSchema });

export const CreateDocumentBodySchema = z.object({
  templateId: z.number().int().positive(),
  values: ProtocolValuesSchema,
  status: z.enum(["draft", "signed"]),
  /** Generated once per new document: a repeated request returns the same document. */
  clientRef: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
});
export type CreateDocumentBody = z.infer<typeof CreateDocumentBodySchema>;

export const UpdateDocumentBodySchema = z.object({
  values: ProtocolValuesSchema,
  status: z.enum(["draft", "signed"]),
});
export type UpdateDocumentBody = z.infer<typeof UpdateDocumentBodySchema>;

export const DoctorDocumentParamsSchema = z.object({
  clinicId: ClinicIdSchema,
  id: Id,
  documentId: Id,
});
