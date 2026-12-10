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
}
