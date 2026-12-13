/**
 * Raw shapes of the existing MyDoc API (https://api.my-doc.kz, 30 documented methods).
 * Field names follow the documentation verbatim. Many types are inferred from examples,
 * so values that appear in several formats are typed as unions and normalised by callers.
 * TODO(verify): every `string | number` below against live responses.
 */

export type Int = number;
/** "YYYY-MM-DD", "YYYY-MM-DD HH:MM:SS" or unix seconds depending on the method. */
export type DayValue = string | number;
/** 0/1 flags sometimes arrive as numbers, sometimes as strings. */
export type Flag = 0 | 1 | "0" | "1";

// ---------- envelope & pagination ----------

export interface OffsetPagination {
  TotalCount: Int;
  Page: Int;
  Limit: Int;
  TotalPages: Int;
}

export interface CursorPagination {
  Limit: Int;
  TotalCount: Int;
  NextCursor: string | number | null;
  HasMore: boolean;
}

export type Pagination = OffsetPagination | CursorPagination;

export interface MyDocEnvelope<T> {
  IsSuccess: boolean;
  Error: string | null;
  Data: T | null;
  Pagination: Pagination | null;
}

export interface OffsetQuery {
  page?: Int;
  limit?: Int;
}

export interface CursorQuery {
  cursor?: string | number;
  limit?: Int;
}

// ---------- 1–2. branches ----------

export interface MyDocBranch {
  id: Int;
  name: string;
  short_name: string | null;
  director: string | null;
  bin: string | null;
}
export interface BranchesQuery extends OffsetQuery {
  id?: Int;
  name?: string;
  short_name?: string;
  director?: string;
  bin?: string;
}

// ---------- 3–4. patients ----------

export interface MyDocPatient {
  id: Int;
  branch_id: Int;
  fio: string;
  is_teen: Flag;
  description: string | null;
  /** "YYYY-MM-DD" */
  dob: string | null;
  sex: Flag;
  /** Example: "+7 777 123 45 67" */
  phone: string | null;
  iin: string | null;
  resident: Flag;
  passport: string | null;
  address: string | null;
  flat_num: string | null;
  /** unix seconds */
  createdate: Int;
  pac_city: string | null;
  online_access: Flag;
  send_notice: Flag;
  reg_from: string | Int | null;
  last_update_time: string;
}
export interface PatientsQuery extends CursorQuery {
  id?: Int;
  branch_id?: Int;
  fio?: string;
  phone?: string;
  iin?: string;
  /** "YYYY-MM-DD HH:MM:SS", returns records updated at or after */
  last_update_time?: string;
}

/** Fields shared by POST /patients and scenario B of POST /appointments. */
export interface NewClientFields {
  /** ≤ 200 chars, Title Case */
  cl_name: string;
  /** "dd.mm.YYYY" */
  cl_dob: string;
  /** 0/1 */
  cl_sex: 0 | 1;
  /** digits with country prefix, e.g. "77771234567" */
  cl_phone: string;
  /** 1 = resident (IIN required), 0 = non-resident (passport required) */
  cl_resident: 0 | 1;
  cl_iin?: string;
  cl_passport?: string;
  rec_address?: string;
  rec_client_flat?: string;
}
export interface CreatePatientBody extends NewClientFields {
  branch_id: Int;
  source: Int;
  country_id: Int;
}
export interface CreatePatientResult {
  id: Int;
}

// ---------- 5. patient sources ----------

export interface MyDocPatientSource {
  id: Int;
  name: string;
}
export interface PatientSourcesQuery extends OffsetQuery {
  id?: Int;
  name?: string;
}

// ---------- 6–7. services & categories ----------

export interface MyDocService {
  id: Int;
  branch_id: Int;
  cat_id: Int;
  is_set: Flag;
  name: string;
  is_action: Flag;
  cost: number | string;
  solary_cost: number | string | null;
  /** Duration in seconds. */
  duration: Int;
  isonline: Flag;
  onlinename: string | null;
  description: string | null;
  iflimittime: Flag;
  period_from: string | null;
  period_to: string | null;
  daysaccess: string | null;
  time_aval_from: string | null;
  time_aval_to: string | null;
  show_onsite: Flag;
  show_mydoc: Flag;
  use_in_analitycs: Flag;
  agree_id: Int | null;
  send_notice: Flag;
  status: Flag;
}
export interface ServicesQuery extends OffsetQuery {
  id?: Int;
  cat_id?: Int;
  branch_id?: Int;
  name?: string;
  status?: 0 | 1;
}

export interface MyDocServiceCategory {
  id: Int;
  branch_id: Int;
  name: string;
}
export interface ServiceCategoriesQuery extends OffsetQuery {
  id?: Int;
  branch_id?: Int;
  name?: string;
}

// ---------- 8. patient-seeing (visits / protocols, read only) ----------

export interface MyDocSeeingDetail {
  detail_id: Int;
  group_num: Int;
  group_name: string;
  /** Format not documented — render as plain text, never as HTML. */
  data: unknown;
}
export interface MyDocPatientSeeing {
  id: Int;
  patient_id: Int;
  user_id: Int;
  /** unix seconds */
  create_date: Int;
  /** MyDoc confirmed that only 1 is visible to patients. */
  status: Int | string;
  token: string | null;
  branch_id: Int;
  last_update_time: string;
  details: MyDocSeeingDetail[];
}
export interface PatientSeeingQuery extends CursorQuery {
  id?: Int;
  patient_id?: Int;
  user_id?: Int;
  branch_id?: Int;
  status?: Int;
  create_date?: string;
  last_update_time?: string;
}

// ---------- 9. journal (appointments) ----------

/** 1 waiting · 2 came · 3 no-show · 4 confirmed · 5 prepaid */
export type JournalStatus = 1 | 2 | 3 | 4 | 5;
export const JOURNAL_STATUS = {
  waiting: 1,
  came: 2,
  noShow: 3,
  confirmed: 4,
  prepaid: 5,
} as const;

export interface MyDocJournalDetail {
  detail_id: Int;
  service_id: Int;
  cost: number | string;
  serv_cost: number | string;
  /** Salary deduction — never show to patients. */
  sal_value: number | string;
  /** seconds */
  duration: Int;
  detail_status: Int | string;
}
export interface MyDocJournalRecord {
  id: Int;
  patient_id: Int;
  dateadd: DayValue;
  day: DayValue;
  timefrom: string | Int;
  timeto: string | Int;
  send_notice: Flag;
  comment: string | null;
  master_id: Int;
  status: JournalStatus | Int;
  /** 1 active · 0 deleted */
  rec_status: Flag;
  token: string | null;
  branch_id: Int;
  reg_from?: string | Int | null;
  /** The documentation example has this key with a trailing space. */
  "reg_from "?: string | Int | null;
  last_update_time: string;
  details: MyDocJournalDetail[];
}
export interface JournalQuery extends CursorQuery {
  id?: Int;
  patient_id?: Int;
  branch_id?: Int;
  master_id?: Int;
  status?: Int;
  rec_status?: 0 | 1;
  /** unix timestamp or "YYYY-MM-DD" */
  day?: DayValue;
  reg_from?: string;
  dateadd?: string;
  last_update_time?: string;
}

// ---------- 10. journaldatalog (change feed) ----------

export const JOURNAL_OPERATION = { created: 14, updated: 15, deleted: 16 } as const;
export type JournalOperationType = (typeof JOURNAL_OPERATION)[keyof typeof JOURNAL_OPERATION];

export interface MyDocJournalLogData {
  /** patient id */ v1?: Int | string | null;
  /** day (unix) */ v2?: Int | string | null;
  /** start, seconds from midnight */ v3?: Int | string | null;
  /** end, seconds from midnight */ v4?: Int | string | null;
  /** duration */ v5?: Int | string | null;
  /** comment */ v6?: string | null;
  /** colour */ v7?: string | null;
  /** doctor (master) id */ v8?: Int | string | null;
  /** status */ v9?: Int | string | null;
  /** SMS flag */ v10?: Int | string | null;
  /** legal representative */ v11?: string | null;
  /** source */ v12?: Int | string | null;
}
export interface MyDocJournalLogEntry {
  id: Int;
  /** appointment (journal) id */
  jr_id: Int;
  author_id: Int | null;
  operation_type: JournalOperationType | Int;
  /** unix seconds */
  operation_date: Int;
  branch_id: Int;
  data: MyDocJournalLogData[];
}
export interface JournalDataLogQuery extends CursorQuery {
  id?: Int;
  branch_id?: Int;
  jr_id?: Int;
  author_id?: Int;
  operation_type?: JournalOperationType;
  operation_date?: string;
  operation_date_from?: string;
  operation_date_to?: string;
  id_from?: Int;
}

// ---------- 11–13. payments ----------

export interface MyDocJournalPayment {
  id: Int;
  parent_id: Int | null;
  operation_type: "income" | "expense" | "refund" | string;
  record_id: Int | null;
  stock_movement_id: Int | null;
  /** 0 service · 1 product */
  is_product: Flag;
  shift_id: Int | null;
  cash_id: Int | null;
  master_id: Int | null;
  client_id: Int | null;
  user_id: Int | null;
  cbitem_type: Int | string | null;
  money: number | string;
  comment: string | null;
  /** 0 deleted · 1 normal */
  status: Flag;
  date: DayValue;
  date_added: DayValue;
  branch_id: Int;
  check_id: Int | null;
  last_update_time: string;
}
export interface JournalPaymentsQuery extends CursorQuery {
  id?: Int;
  branch_id?: Int;
  parent_id?: Int;
  operation_type?: "income" | "expense" | "refund";
  record_id?: Int;
  stock_movement_id?: Int;
  is_product?: 0 | 1;
  shift_id?: Int;
  cash_id?: Int;
  master_id?: Int;
  client_id?: Int;
  user_id?: Int;
  cbitem_type?: Int;
  status?: 0 | 1;
  date?: string;
  date_from?: string;
  date_to?: string;
  comment?: string;
  check_id?: Int;
  last_update_time?: string;
}

/**
 * POST /payments is a CASH-DESK operation of the clinic, not online payment.
 * Never call it from patient flows (ТЗ п. 7: no own payment system, no duplicate payments).
 */
export interface CreatePaymentBody {
  /** ≤ 150 chars, unique — idempotency key on the MyDoc side */
  number: string;
  branch_id: Int;
  cl_id: Int;
  record_id: Int;
  cash_id: Int;
  master_id: Int;
  isProduct: 0 | 1;
  money: number;
  reservdate: string | Int;
  autocheck: 0 | 1;
}
export interface CreatePaymentResult {
  payment_ids: Int[];
}
export interface CancelPaymentBody {
  payment_id: Int;
}

// ---------- 14–16. cash boxes ----------

export interface MyDocCashbox {
  id: Int;
  branch_id: Int;
  name: string;
  comment: string | null;
  /** 0 cash · 1 non-cash */
  cashtype: Flag;
}
export interface CashboxesQuery extends OffsetQuery {
  id?: Int;
  branch_id?: Int;
  cashtype?: 0 | 1;
  name?: string;
}
export interface MyDocCashboxItem {
  id: Int;
  branch_id: Int;
  name: string;
  comment: string | null;
  /** 0 expense · 1 income */
  type: Flag;
}
export interface CashboxItemsQuery extends OffsetQuery {
  id?: Int;
  branch_id?: Int;
  type?: 0 | 1;
  name?: string;
}
export interface MyDocCashShift {
  id: Int;
  cash_id: Int;
  open_user_id: Int;
  shift_start: string | Int;
  shift_end: string | Int | null;
  initial_amount: number | string;
  final_amount: number | string | null;
  calculated_amount: number | string | null;
  difference: number | string | null;
  status: "open" | "closed" | string;
  notes: string | null;
  closed_by: Int | null;
  created_at: string | Int;
  branch_id: Int;
}
export interface CashShiftsQuery extends OffsetQuery {
  id?: Int;
  cash_id?: Int;
  open_user_id?: Int;
  closed_by?: Int;
  status?: "open" | "closed";
  branch_id?: Int;
  shift_start_from?: string;
  shift_start_to?: string;
  created_from?: string;
  created_to?: string;
  notes?: string;
}

// ---------- 17–20. staff ----------

export interface MyDocWorktime {
  id: Int;
  branch_id: Int;
  /** unix seconds */
  day: Int;
  doc_id: Int;
  time_from: string | Int;
  time_to: string | Int;
  user_id: Int;
  date_added: string | Int;
  is_staff: Flag;
}
export interface WorktimeQuery extends OffsetQuery {
  id?: Int;
  branch_id?: Int;
  user_id?: Int;
  doc_id?: Int;
  is_staff?: 0 | 1;
  /** timestamp */
  day?: Int;
}
/** No phone field — a doctor cannot be matched by phone through the API. */
export interface MyDocUser {
  id: Int;
  fullname: string;
  username: string;
}
export interface UsersQuery extends OffsetQuery {
  id?: Int;
  /** Spelled so by the live API (`branch_id` is rejected as an unknown parameter), unlike the docs */
  branche_id?: Int;
  username?: string;
  fullname?: string;
}
export interface MyDocPosition {
  id: Int;
  name: string;
  description: string | null;
  branch_id: Int;
}
export interface PositionsQuery extends OffsetQuery {
  id?: Int;
  branch_id?: Int;
  name?: string;
}
export interface MyDocUserPosition {
  id: Int;
  user_id: Int;
  pos_id: Int;
  branch_id: Int;
}
export interface UserPositionsQuery extends OffsetQuery {
  id?: Int;
  user_id?: Int;
  pos_id?: Int;
  branch_id?: Int;
}

// ---------- 21. payment checks ----------

export interface MyDocPaymentCheck {
  id: Int;
  parent_id: Int | null;
  number: string;
  patient_id: Int;
  author_id: Int | null;
  money: number | string;
  type: Int | string;
  mode: Int | string;
  token: string | null;
  time: string | Int;
  /** Link to the fiscal receipt */
  url: string | null;
  status: Flag;
  branch_id: Int;
}
export interface PaymentChecksQuery extends OffsetQuery {
  id?: Int;
  branch_id?: Int;
  patient_id?: Int;
  author_id?: Int;
  parent_id?: Int;
  number?: string;
  type?: Int;
  mode?: Int;
  status?: 0 | 1;
}

// ---------- 22. countries ----------

export interface MyDocCountry {
  id: Int;
  flag: string | null;
  name: string;
  prefix: string;
  code: string;
  /** Mask without prefix, "9" = required digit */
  mask: string | null;
}
export interface CountriesQuery extends OffsetQuery {
  id?: Int;
  name?: string;
  code?: string;
  prefix?: string;
}

// ---------- 23–25. online booking ----------

export interface MyDocBookingCategory {
  id: Int;
  name: string;
  branch_id: Int;
}
export interface MyDocBookingService {
  id: Int;
  cat_id: Int;
  branch_id: Int;
  name: string;
  cost: number;
  /** Personal doctor prices */
  minCost: number;
  maxCost: number;
  /** seconds */
  duration: Int;
  isonline: Flag;
  status: Flag;
  slots_count: Int;
  /** seconds */
  max_window: Int;
  first_date: string | null;
}
export interface BookingServicesResult {
  categories: MyDocBookingCategory[];
  services: MyDocBookingService[];
}
export interface BookingServicesQuery {
  branch_id: Int;
  /** CSV */
  service_ids?: string;
  staff_id?: Int;
}

export interface MyDocBookingStaff {
  id: Int;
  fullname: string;
  position: string | null;
  photo: string | null;
  reviews_count: Int;
  rating: number | null;
  duration: Int;
  cost: number;
  sort: Int;
}
export interface BookingStaffQuery {
  branch_id: Int;
  /** CSV */
  service_ids: string;
}

export interface MyDocSlotWindow {
  /** seconds from midnight */
  from: Int;
  to: Int;
  from_time: string;
  to_time: string;
}
export interface BookingAvailabilityResult {
  date: string | null;
  date_ts: Int | null;
  master_id: Int;
  service_ids: Int[];
  min_duration: Int | null;
  slots: MyDocSlotWindow[];
  available_dates: string[];
}
export interface BookingAvailabilityQuery {
  branch_id: Int;
  /** CSV */
  service_ids: string;
  staff_id: Int;
  /** "YYYY-MM-DD"; omitted = first available day */
  datetime?: string;
}

// ---------- 26–28. appointments ----------

interface AppointmentBase {
  branch_id: Int;
  master_id: Int;
  /** CSV */
  service_ids: string;
  /** "YYYY-MM-DD" */
  day: string;
  /** "HH:MM" */
  time_from: string;
  country_id: Int;
  source: Int;
}
/** Scenario A: existing patient of the subscriber with online access (cl_* ignored). */
export interface CreateAppointmentForPatient extends AppointmentBase {
  cl_id: Int;
}
/** Scenario B: MyDoc finds the patient by IIN or creates a card. */
export interface CreateAppointmentForNewClient extends AppointmentBase, NewClientFields {
  /** 1 (default) — update the found patient's data */
  cl_need_update?: 0 | 1;
}
export type CreateAppointmentBody = CreateAppointmentForPatient | CreateAppointmentForNewClient;

export interface CreateAppointmentResult {
  id: Int;
  token: string | null;
  day: string;
  time_from: string;
  time_to: string;
  master_id: Int;
  patient_id: Int;
  is_new_patient: boolean | Flag;
  total_cost: number;
  duration: Int;
}

export interface CancelAppointmentQuery {
  branch_id: Int;
  /** TODO(verify): integer in request, string|null in response */
  calling_res?: Int;
  /** ≤ 255 chars */
  comment?: string;
}
export interface CancelAppointmentResult {
  id: Int;
  status: 0;
  calling_res: string | Int | null;
  comment: string | null;
  cancelled_at: string | Int;
}

export interface RescheduleAppointmentBody {
  day?: string;
  time_from?: string;
  master_id?: Int;
  /** Full new list, CSV */
  service_ids?: string;
}
export interface RescheduleAppointmentResult {
  id: Int;
  day: string;
  time_from: string;
  time_to: string;
  master_id: Int;
  patient_id: Int;
  duration: Int;
  total_cost: number;
  updated_at: string | Int;
  old: { day: string; time_from: string; master_id: Int };
}

// ---------- 29–30. reviews (read only) ----------

export interface MyDocReview {
  id: Int;
  master_id: Int;
  day_added: string | Int;
  date_added: string | Int;
  client_id: Int | null;
  client_name: string | null;
  review: string | null;
  answer: string | null;
  stars: Int;
  /** 0 hidden · 1 active */
  status: Flag;
  branch_id: Int;
}
export interface ReviewsQuery extends OffsetQuery {
  id?: Int;
  master_id?: Int;
  client_id?: Int;
  branch_id?: Int;
  stars?: Int;
  status?: 0 | 1;
  client_name?: string;
  review?: string;
  day_added?: string;
  date_added_from?: string;
  date_added_to?: string;
}
