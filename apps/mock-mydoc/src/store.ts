import type {
  MyDocBranch,
  MyDocCashbox,
  MyDocCashboxItem,
  MyDocCashShift,
  MyDocCountry,
  MyDocJournalLogEntry,
  MyDocJournalPayment,
  MyDocPatient,
  MyDocPatientSeeing,
  MyDocPatientSource,
  MyDocPaymentCheck,
  MyDocPosition,
  MyDocReview,
  MyDocService,
  MyDocServiceCategory,
  MyDocUser,
  MyDocUserPosition,
  MyDocWorktime,
} from "@mydoc/mydoc-client";

/** Internal appointment row; serialised to the documented /journal shape on output. */
export interface JournalRow {
  id: number;
  patient_id: number;
  branch_id: number;
  master_id: number;
  /** "YYYY-MM-DD" */
  day: string;
  /** seconds from midnight */
  from: number;
  to: number;
  status: number;
  rec_status: 0 | 1;
  services: { service_id: number; cost: number; duration: number }[];
  comment: string | null;
  token: string;
  reg_from: string;
  /** unix seconds */
  dateadd: number;
  last_update: number;
  calling_res: number | null;
  cancel_comment: string | null;
  cancelled_at: number | null;
}

export interface StaffService {
  service_id: number;
  /** Personal price of this doctor, falls back to the service cost. */
  cost?: number;
}

export type TemplateFieldType =
  "text" | "textarea" | "number" | "select" | "multiselect" | "checkbox" | "date";

export interface ProtocolTemplate {
  id: number;
  name: string;
  kind: "consultation" | "ultrasound" | "certificate";
  sections: {
    id: string;
    title: string;
    fields: {
      id: string;
      label: string;
      type: TemplateFieldType;
      required: boolean;
      options?: string[];
      default?: string | number | boolean | string[];
      hint?: string;
      unit?: string;
    }[];
  }[];
}

export interface SavedProtocol {
  journal_id: number;
  template_id: number;
  author_id: number;
  status: "draft" | "final";
  values: Record<string, unknown>;
  seeing_id: number;
  updated_at: number;
}

/** A document the doctor issues at a visit (ТЗ 5.10): certificate by a template, draft → signed. */
export interface DoctorDocument {
  id: number;
  journal_id: number;
  patient_id: number;
  branch_id: number;
  author_id: number;
  template_id: number;
  title: string;
  kind: string;
  values: Record<string, unknown>;
  status: "draft" | "signed";
  /** Client-generated key: repeating the same create returns the same document. */
  client_ref: string;
  created_at: number;
  updated_at: number;
  signed_at: number | null;
}

/** Exact link in the synthetic MIS. It is not part of the published MyDoc contract. */
export type DemoPatientSeeing = MyDocPatientSeeing & { journal_id?: number };

export interface Subscriber {
  key: string;
  name: string;
  token: string;
  branches: MyDocBranch[];
  patients: MyDocPatient[];
  /** Patients the clinic blocked from online booking. */
  blacklist: Set<number>;
  sources: MyDocPatientSource[];
  categories: MyDocServiceCategory[];
  services: MyDocService[];
  users: MyDocUser[];
  positions: MyDocPosition[];
  userPositions: MyDocUserPosition[];
  worktime: MyDocWorktime[];
  staffServices: Map<number, StaffService[]>;
  /** Doctor photo URLs (null = initials in the app). */
  photos: Map<number, string | null>;
  journal: JournalRow[];
  dataLog: MyDocJournalLogEntry[];
  seeing: DemoPatientSeeing[];
  payments: MyDocJournalPayment[];
  checks: MyDocPaymentCheck[];
  cashboxes: MyDocCashbox[];
  cashboxItems: MyDocCashboxItem[];
  cashShifts: MyDocCashShift[];
  reviews: MyDocReview[];
  templates: ProtocolTemplate[];
  protocols: Map<number, SavedProtocol>;
  documents: Map<number, DoctorDocument>;
  /** POST /payments idempotency: number → payment ids. */
  paymentNumbers: Map<string, number[]>;
  nextId: Record<
    "patient" | "journal" | "log" | "seeing" | "payment" | "check" | "document",
    number
  >;
}

export interface MockStore {
  subscribers: Subscriber[];
  countries: MyDocCountry[];
  bySubscriberToken(token: string): Subscriber | undefined;
}

export function createStore(subscribers: Subscriber[], countries: MyDocCountry[]): MockStore {
  return {
    subscribers,
    countries,
    bySubscriberToken: (token) => subscribers.find((s) => s.token === token),
  };
}

export const nowUnix = (): number => Math.floor(Date.now() / 1000);
