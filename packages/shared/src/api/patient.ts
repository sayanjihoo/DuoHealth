import { z } from "zod";
import { ClinicIdSchema } from "./me";

/**
 * Patient API of the gateway (ТЗ п. 4.2–4.10). Every item carries clinic, branch and date
 * (ТЗ п. 3.1, 3.3), so the app never shows data without saying where it came from.
 */

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Дата в формате ГГГГ-ММ-ДД");
const Time = z.string().regex(/^\d{2}:\d{2}$/, "Время в формате ЧЧ:ММ");
const Id = z.coerce.number().int().positive();
/** "1201,1203" → [1201, 1203] */
const IdList = z
  .string()
  .regex(/^\d+(,\d+)*$/, "Список id через запятую")
  .transform((s) => s.split(",").map(Number));

export const ClinicParamsSchema = z.object({ clinicId: ClinicIdSchema });
export const AppointmentParamsSchema = z.object({ clinicId: ClinicIdSchema, id: Id });

export const PlaceSchema = z.object({
  clinicId: ClinicIdSchema,
  clinicName: z.string(),
  /** "mock" — synthetic demo clinic: the app must say «демо-МИС», never «MyDoc». */
  source: z.enum(["mydoc", "mock"]),
  branchId: z.number().int(),
  branchName: z.string(),
  branchAddress: z.string().nullable(),
});
export type Place = z.infer<typeof PlaceSchema>;

export const DoctorRefSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  position: z.string().nullable(),
});
export type DoctorRef = z.infer<typeof DoctorRefSchema>;

// ---------- booking wizard ----------

export const BookingServicesQuerySchema = z.object({ branchId: Id });

export const BookingServiceSchema = z.object({
  id: z.number().int(),
  categoryId: z.number().int(),
  name: z.string(),
  cost: z.number(),
  /** Personal prices of doctors: shown as «от … до …». */
  minCost: z.number(),
  maxCost: z.number(),
  durationMin: z.number().int(),
  firstDate: Day.nullable(),
});
export type BookingService = z.infer<typeof BookingServiceSchema>;

export const BookingServicesResponseSchema = z.object({
  categories: z.array(z.object({ id: z.number().int(), name: z.string() })),
  services: z.array(BookingServiceSchema),
});
export type BookingServicesResponse = z.infer<typeof BookingServicesResponseSchema>;

export const BookingDoctorsQuerySchema = z.object({ branchId: Id, serviceIds: IdList });

export const BookingDoctorSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  position: z.string().nullable(),
  photo: z.string().nullable(),
  rating: z.number().nullable(),
  reviewsCount: z.number().int(),
  cost: z.number(),
  durationMin: z.number().int(),
});
export type BookingDoctor = z.infer<typeof BookingDoctorSchema>;

export const BookingDoctorsResponseSchema = z.object({ doctors: z.array(BookingDoctorSchema) });
export type BookingDoctorsResponse = z.infer<typeof BookingDoctorsResponseSchema>;

// ---------- specialists of a branch ----------

export const BranchStaffQuerySchema = z.object({ branchId: Id });

export const BranchStaffDoctorSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  photo: z.string().nullable(),
  rating: z.number().nullable(),
  /** Online services this doctor provides in the branch (/bookingstaff per service). */
  services: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      durationMin: z.number().int(),
    }),
  ),
});
export type BranchStaffDoctor = z.infer<typeof BranchStaffDoctorSchema>;

export const BranchStaffResponseSchema = z.object({
  /** "mock" — synthetic demo clinic: never presented as MyDoc data. */
  source: z.enum(["mydoc", "mock"]),
  /** When the gateway read this from the clinic's system (ISO). The app shows it. */
  fetchedAt: z.string(),
  /** false — some services could not be read; the list may lack doctors. */
  complete: z.boolean(),
  /** Grouped by the doctor's registered position (/userpositions → /positions). */
  specialties: z.array(
    z.object({
      /** null — no position is registered for these doctors in MyDoc. */
      name: z.string().nullable(),
      doctors: z.array(BranchStaffDoctorSchema),
    }),
  ),
});
export type BranchStaffResponse = z.infer<typeof BranchStaffResponseSchema>;

export const AvailabilityQuerySchema = z.object({
  branchId: Id,
  serviceIds: IdList,
  doctorId: Id,
  /** Omitted — the first day with free time. */
  date: Day.optional(),
});

export const StartTimeSchema = z.object({
  time: Time,
  part: z.enum(["morning", "day", "evening"]),
});
export type StartTimeItem = z.infer<typeof StartTimeSchema>;

export const AvailabilityResponseSchema = z.object({
  date: Day,
  availableDates: z.array(Day),
  durationMin: z.number().int(),
  times: z.array(StartTimeSchema),
});
export type AvailabilityResponse = z.infer<typeof AvailabilityResponseSchema>;

export const CreateAppointmentBodySchema = z.object({
  branchId: z.number().int().positive(),
  serviceIds: z.array(z.number().int().positive()).min(1).max(10),
  doctorId: z.number().int().positive(),
  day: Day,
  time: Time,
});
export type CreateAppointmentBody = z.infer<typeof CreateAppointmentBodySchema>;

/**
 * First visit to a clinic where the patient has no card yet (ТЗ 2.4, scenario B of
 * POST /appointments). The patient fills it in and agrees to the processing of personal data.
 */
export const NewPatientSchema = z
  .object({
    /** Фамилия Имя Отчество */
    fullName: z
      .string()
      .trim()
      .min(3, "Укажите фамилию и имя")
      .max(200)
      .regex(/^[\p{L}\s'’.-]+$/u, "Только буквы, пробел и дефис")
      .refine((v) => v.split(/\s+/).length >= 2, "Укажите фамилию и имя"),
    birthDate: Day,
    sex: z.enum(["female", "male"]),
    /**
     * WhatsApp number for the clinic's reminders. Omitted by a signed-in patient — the login
     * phone is used; a guest must give it.
     */
    phone: z.string().min(10).max(20).optional(),
    /** Resident of Kazakhstan: IIN is required; otherwise a passport number. */
    resident: z.boolean().default(true),
    iin: z
      .string()
      .regex(/^\d{12}$/, "ИИН — 12 цифр")
      .optional(),
    passport: z.string().trim().min(5).max(30).optional(),
    consent: z.literal(true, "Нужно согласие на обработку персональных данных"),
  })
  .superRefine((p, ctx) => {
    if (p.resident && !p.iin)
      ctx.addIssue({ code: "custom", path: ["iin"], message: "Укажите ИИН" });
    if (!p.resident && !p.passport)
      ctx.addIssue({ code: "custom", path: ["passport"], message: "Укажите номер паспорта" });
  });
export type NewPatient = z.infer<typeof NewPatientSchema>;

export const FirstAppointmentBodySchema = CreateAppointmentBodySchema.extend({
  patient: NewPatientSchema,
});
export type FirstAppointmentBody = z.infer<typeof FirstAppointmentBodySchema>;

export const RescheduleAppointmentBodySchema = z.object({
  day: Day,
  time: Time,
  /** Another doctor of the same branch; omitted — the same doctor. */
  doctorId: z.number().int().positive().optional(),
});
export type RescheduleAppointmentBody = z.infer<typeof RescheduleAppointmentBodySchema>;

export const CancelAppointmentQuerySchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

// ---------- appointments ----------

export const APPOINTMENT_STATUSES = [
  "waiting",
  "confirmed",
  "prepaid",
  "came",
  "noShow",
  "cancelled",
] as const;
export const AppointmentStatusSchema = z.enum(APPOINTMENT_STATUSES);
export type AppointmentStatus = z.infer<typeof AppointmentStatusSchema>;

export const AppointmentSchema = z.object({
  id: z.number().int(),
  place: PlaceSchema,
  day: Day,
  timeFrom: Time,
  timeTo: Time,
  doctor: DoctorRefSchema,
  services: z.array(z.object({ id: z.number().int(), name: z.string(), cost: z.number() })),
  serviceNamesDeferred: z.literal(true).optional(),
  totalCost: z.number(),
  status: AppointmentStatusSchema,
  /** Clinic rules allow it right now (ТЗ 4.3); the server checks again on the action. */
  canCancel: z.boolean(),
  canReschedule: z.boolean(),
  attendance: z.object({ revision: z.string(), confirmed: z.boolean() }).optional(),
});
export type Appointment = z.infer<typeof AppointmentSchema>;

export const AppointmentsQuerySchema = z.object({
  scope: z.enum(["upcoming", "past"]).default("upcoming"),
  clinicId: ClinicIdSchema.optional(),
  view: z.enum(["summary", "timeline"]).optional(),
});

export const AppointmentsResponseSchema = z.object({
  appointments: z.array(AppointmentSchema),
  /** Clinics that did not answer — the list may be incomplete; the app says so. */
  unavailableClinics: z.array(z.object({ clinicId: ClinicIdSchema, clinicName: z.string() })),
});
export type AppointmentsResponse = z.infer<typeof AppointmentsResponseSchema>;

export const AppointmentResponseSchema = z.object({ appointment: AppointmentSchema });

export const FirstAppointmentResponseSchema = z.object({
  appointment: AppointmentSchema,
  /**
   * The card is now in «Мои записи» and the medical record of this account. False when the
   * clinic already had a card for this IIN with another phone: the visit is booked, but the
   * card is linked only after the registry confirms the phone.
   */
  linked: z.boolean(),
});
export type FirstAppointmentResponse = z.infer<typeof FirstAppointmentResponseSchema>;

// ---------- medical record (visits = /patient-seeing) ----------

export const VisitSummarySchema = z.object({
  id: z.number().int(),
  /** Present only when the source confirms this journal relation. */
  appointmentId: z.number().int().positive().optional(),
  place: PlaceSchema,
  day: Day,
  time: Time,
  doctor: DoctorRefSchema,
  /** First group names, e.g. «Жалобы · Заключение». */
  sections: z.array(z.string()),
});
export type VisitSummary = z.infer<typeof VisitSummarySchema>;

export const VisitsResponseSchema = z.object({ visits: z.array(VisitSummarySchema) });

export const VisitSchema = VisitSummarySchema.extend({
  /** Protocol groups as plain text (format of MyDoc `data` is not documented — never HTML). */
  groups: z.array(z.object({ title: z.string(), text: z.string() })),
});
export type Visit = z.infer<typeof VisitSchema>;
export const VisitParamsSchema = z.object({ clinicId: ClinicIdSchema, id: Id });
export const VisitResponseSchema = z.object({ visit: VisitSchema });

// ---------- payments (per clinic, ТЗ 4.10) ----------

export const PaymentSchema = z.object({
  id: z.number().int(),
  place: PlaceSchema,
  day: Day,
  amount: z.number(),
  kind: z.enum(["payment", "refund"]),
  appointmentId: z.number().int().nullable(),
});
export type Payment = z.infer<typeof PaymentSchema>;

export const ReceiptSchema = z.object({
  id: z.number().int(),
  place: PlaceSchema,
  day: Day,
  number: z.string(),
  amount: z.number(),
  /** Fiscal receipt link from MyDoc /paymentchecks.url */
  url: z.string().nullable(),
});
export type Receipt = z.infer<typeof ReceiptSchema>;

export const PaymentsResponseSchema = z.object({
  payments: z.array(PaymentSchema),
  receipts: z.array(ReceiptSchema),
  totalPaid: z.number(),
  /** Online payment (Kaspi/WebKassa) needs a MyDoc API method that does not exist yet. */
  onlinePayment: z.enum(["live", "demo", "unavailable"]),
});
export type PaymentsResponse = z.infer<typeof PaymentsResponseSchema>;

// ---------- documents, lab results, media, bonuses (ТЗ 4.6–4.9, 6) ----------

const FileMode = z.enum(["live", "demo"]);

export const PatientFileSchema = z.object({
  id: z.number().int(),
  place: PlaceSchema,
  day: Day,
  title: z.string(),
  /** conclusion · referral · certificate · lab · image · video … */
  kind: z.string(),
  /** Linked visit (ТЗ 6: attach to the last matching visit, otherwise «Документы») */
  appointmentId: z.number().int().nullable(),
  url: z.string().nullable(),
  mime: z.string().nullable(),
  signed: z.boolean(),
});
export type PatientFile = z.infer<typeof PatientFileSchema>;

export const LabResultSchema = PatientFileSchema.extend({
  status: z.enum(["ready", "pending"]),
  items: z.array(
    z.object({
      name: z.string(),
      value: z.string(),
      unit: z.string().nullable(),
      reference: z.string().nullable(),
    }),
  ),
});
export type LabResult = z.infer<typeof LabResultSchema>;

export const PatientFilesResponseSchema = z.object({
  mode: FileMode,
  documents: z.array(PatientFileSchema),
  labResults: z.array(LabResultSchema),
  media: z.array(PatientFileSchema),
});
export type PatientFilesResponse = z.infer<typeof PatientFilesResponseSchema>;

export const BonusesResponseSchema = z.object({
  mode: FileMode,
  clinicId: ClinicIdSchema,
  balance: z.number(),
  rules: z.string().nullable(),
  history: z.array(z.object({ day: Day, amount: z.number(), reason: z.string() })),
});
export type BonusesResponse = z.infer<typeof BonusesResponseSchema>;

// ---------- profile (ТЗ 4.1) ----------

export const PatientProfileCardSchema = z.object({
  clinicId: ClinicIdSchema,
  clinicName: z.string(),
  fullName: z.string(),
  birthDate: Day.nullable(),
  sex: z.enum(["male", "female"]).nullable(),
  phone: z.string().nullable(),
  iinMasked: z.string().nullable(),
  address: z.string().nullable(),
});
export const PatientProfileResponseSchema = z.object({
  cards: z.array(PatientProfileCardSchema),
  /** No MyDoc method edits a card yet — changes go through the clinic's front desk. */
  editable: z.boolean(),
  unavailableClinics: z.array(z.object({ clinicId: ClinicIdSchema, clinicName: z.string() })),
});
export type PatientProfileResponse = z.infer<typeof PatientProfileResponseSchema>;
