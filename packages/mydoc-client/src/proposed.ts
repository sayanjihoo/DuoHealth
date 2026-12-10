import { PRIORITY } from "./limiter";
import type { MyDocClient } from "./client";

/**
 * PROPOSED methods (docs/openapi-proposed.yaml) — they are NOT in the MyDoc API today. Only demo
 * clinics (apps/mock-mydoc, prefix /x-proposed) answer them; the gateway calls them only for a
 * clinic whose capability is "demo". They go through the same client and per-clinic limiter.
 */
export type TemplateFieldType =
  "text" | "textarea" | "number" | "select" | "multiselect" | "checkbox" | "date";

export interface ProposedTemplateField {
  id: string;
  label: string;
  type: TemplateFieldType;
  required: boolean;
  options?: string[];
  default?: string | number | boolean | string[];
  hint?: string;
  unit?: string;
}

export interface ProposedTemplate {
  id: number;
  name: string;
  kind: string;
  sections: { id: string; title: string; fields: ProposedTemplateField[] }[];
}

export interface ProposedSavedProtocol {
  journal_id: number;
  template_id: number;
  author_id: number;
  status: "draft" | "final";
  values: Record<string, unknown>;
  seeing_id: number;
  updated_at: number;
}

export interface ProposedDocument {
  id: number;
  journal_id: number | null;
  branch_id: number;
  title: string;
  kind: string;
  date: string;
  file_url: string;
  mime: string;
  signed?: boolean;
}
/** A document the doctor issues at a visit (ТЗ 5.10): draft → signed, then read-only. */
export interface ProposedDoctorDocument {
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
  created_at: number;
  updated_at: number;
  signed_at: number | null;
  file_url: string;
  mime: string;
}
/** Signature of the doctor and seal of the clinic — PNG files uploaded to the MIS. */
export interface ProposedSignature {
  user_id: number;
  signature_url: string | null;
  stamp_url: string | null;
  mime: string;
}
export interface ProposedLabResult {
  id: number;
  journal_id: number | null;
  branch_id: number;
  title: string;
  date: string;
  status: string;
  items: { name: string; value: string; unit: string | null; reference: string | null }[];
  file_url: string | null;
}
export interface ProposedMedia {
  id: number;
  journal_id: number | null;
  branch_id: number;
  title: string;
  kind: "image" | "video" | string;
  date: string;
  file_url: string;
  mime: string;
}
export interface ProposedBonuses {
  balance: number;
  currency: string;
  rules: string | null;
  history: { date: string; amount: number; reason: string }[];
}

const P = "/x-proposed";

export class ProposedMethods {
  constructor(private readonly client: MyDocClient) {}

  templates() {
    return this.client
      .request<Pick<ProposedTemplate, "id" | "name" | "kind">[]>("GET", `${P}/protocol-templates`, {
        priority: PRIORITY.normal,
      })
      .then((r) => r.data);
  }

  template(id: number) {
    return this.client
      .request<ProposedTemplate>("GET", `${P}/protocol-templates/${id}`, {
        priority: PRIORITY.interactive,
      })
      .then((r) => r.data);
  }

  protocol(journalId: number) {
    return this.client
      .request<ProposedSavedProtocol | null>("GET", `${P}/protocols/${journalId}`, {
        priority: PRIORITY.interactive,
      })
      .then((r) => r.data);
  }

  /** Idempotent by journal id: saving again replaces the protocol of this visit. */
  saveProtocol(
    journalId: number,
    body: {
      template_id: number;
      author_id: number;
      values: Record<string, unknown>;
      status: "draft" | "final";
    },
  ) {
    return this.client
      .request<ProposedSavedProtocol>("PUT", `${P}/protocols/${journalId}`, {
        body,
        priority: PRIORITY.interactive,
        retries: 0,
      })
      .then((r) => r.data);
  }

  /** 1 waiting · 2 came · 3 no-show · 4 confirmed */
  setVisitStatus(journalId: number, body: { status: 1 | 2 | 3 | 4; author_id: number }) {
    return this.client
      .request<{ id: number; status: number }>("PUT", `${P}/appointments/${journalId}/status`, {
        body,
        priority: PRIORITY.interactive,
      })
      .then((r) => r.data);
  }

  documents(patientId: number) {
    return this.client
      .request<ProposedDocument[]>("GET", `${P}/patients/${patientId}/documents`, {
        priority: PRIORITY.normal,
      })
      .then((r) => r.data);
  }

  signature(userId: number) {
    return this.client
      .request<ProposedSignature>("GET", `${P}/users/${userId}/signature`, {
        priority: PRIORITY.normal,
      })
      .then((r) => r.data);
  }

  visitDocuments(journalId: number) {
    return this.client
      .request<ProposedDoctorDocument[]>("GET", `${P}/appointments/${journalId}/documents`, {
        priority: PRIORITY.interactive,
      })
      .then((r) => r.data);
  }

  /** Idempotent by client_ref: the same key returns the document created the first time. */
  createDocument(
    journalId: number,
    body: {
      template_id: number;
      author_id: number;
      values: Record<string, unknown>;
      status: "draft" | "signed";
      client_ref: string;
    },
  ) {
    return this.client
      .request<ProposedDoctorDocument>("POST", `${P}/appointments/${journalId}/documents`, {
        body,
        priority: PRIORITY.interactive,
        // Safe to repeat: the MIS deduplicates by client_ref.
        retries: 2,
      })
      .then((r) => r.data);
  }

  updateDocument(
    id: number,
    body: { author_id: number; values: Record<string, unknown>; status: "draft" | "signed" },
  ) {
    return this.client
      .request<ProposedDoctorDocument>("PUT", `${P}/documents/${id}`, {
        body,
        priority: PRIORITY.interactive,
        retries: 0,
      })
      .then((r) => r.data);
  }

  labResults(patientId: number) {
    return this.client
      .request<ProposedLabResult[]>("GET", `${P}/patients/${patientId}/lab-results`, {
        priority: PRIORITY.normal,
      })
      .then((r) => r.data);
  }

  media(patientId: number) {
    return this.client
      .request<ProposedMedia[]>("GET", `${P}/patients/${patientId}/media`, {
        priority: PRIORITY.normal,
      })
      .then((r) => r.data);
  }

  bonuses(patientId: number) {
    return this.client
      .request<ProposedBonuses>("GET", `${P}/patients/${patientId}/bonuses`, {
        priority: PRIORITY.normal,
      })
      .then((r) => r.data);
  }
}
