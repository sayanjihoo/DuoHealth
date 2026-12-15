import type { ProtocolTemplate, SaveProtocolBody } from "@mydoc/shared";

/**
 * Protocol drafts for LIVE MyDoc clinics (jury issue 1, ТЗ 5.7–5.9).
 *
 * MyDoc's API (30 documented methods, re-checked 15 Dec 2026) has no protocol template or protocol
 * write method: protocols can only be read through GET /patientseeing. Until MyDoc adds them
 * (docs/api-gap-proposal.md §2), a doctor can open a DuoHealth template, fill it and keep a DRAFT
 * here — labelled «не отправлен в MyDoc» in the app. Nothing here pretends to be MyDoc:
 *
 * - templates are DuoHealth's own (ids ≥ 900 000), named as such, not «шаблоны MyDoc»;
 * - only `draft` is accepted; a final protocol is refused, because «итоговый» means «in MyDoc»;
 * - drafts live in gateway memory for 24 h and are never written to a database: ТЗ forbids a
 *   separate medical database, and a restart simply drops them;
 * - patients never see drafts: their records are read from MyDoc only.
 *
 * When MyDoc ships PUT /protocols/{journal_id}, the clinic's `protocols` capability turns `live`
 * and the same screens save to MyDoc; this module is then unused for that clinic.
 */

export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_DRAFTS = 2000;

export const DRAFT_TEMPLATES: ProtocolTemplate[] = [
  {
    id: 900_001,
    name: "Консультативный приём · шаблон DuoHealth",
    kind: "consultation",
    sections: [
      {
        id: "complaints",
        title: "Жалобы",
        fields: [
          { id: "complaints", label: "Жалобы со слов пациента", type: "textarea", required: true },
        ],
      },
      {
        id: "anamnesis",
        title: "Анамнез",
        fields: [
          { id: "anamnesis", label: "Анамнез заболевания", type: "textarea", required: false },
          {
            id: "allergy",
            label: "Аллергологический анамнез",
            type: "select",
            required: true,
            options: ["Не отягощён", "Отягощён", "Не уточнён"],
            default: "Не уточнён",
          },
        ],
      },
      {
        id: "exam",
        title: "Объективный осмотр",
        fields: [
          { id: "temperature", label: "Температура", type: "number", required: false, unit: "°C" },
          {
            id: "pressure",
            label: "Артериальное давление",
            type: "text",
            required: false,
            hint: "Например, 120/80",
          },
          { id: "exam_notes", label: "Данные осмотра", type: "textarea", required: false },
        ],
      },
      {
        id: "conclusion",
        title: "Заключение",
        fields: [{ id: "conclusion", label: "Заключение врача", type: "textarea", required: true }],
      },
      {
        id: "recommendations",
        title: "Рекомендации и назначения",
        fields: [
          {
            id: "recommendations",
            label: "Рекомендации и назначения",
            type: "textarea",
            required: false,
          },
          { id: "next_visit", label: "Повторный приём", type: "date", required: false },
        ],
      },
    ],
  },
  {
    id: 900_002,
    name: "УЗИ (общий протокол) · шаблон DuoHealth",
    kind: "ultrasound",
    sections: [
      {
        id: "study",
        title: "Исследование",
        fields: [
          { id: "area", label: "Область исследования", type: "text", required: true },
          {
            id: "quality",
            label: "Условия визуализации",
            type: "select",
            required: false,
            options: ["Удовлетворительные", "Затруднены"],
          },
          { id: "description", label: "Описание", type: "textarea", required: true },
        ],
      },
      {
        id: "conclusion",
        title: "Заключение",
        fields: [
          { id: "conclusion", label: "Заключение", type: "textarea", required: true },
          { id: "recommendations", label: "Рекомендации", type: "textarea", required: false },
        ],
      },
    ],
  },
];

export interface DraftProtocol {
  journal_id: number;
  template_id: number;
  status: "draft";
  values: SaveProtocolBody["values"];
  updated_at: number;
  author_id: number;
}

/** Per-process draft buffer, keyed by clinic and visit. Not a database: see the header. */
export class ProtocolDraftStore {
  private readonly drafts = new Map<string, { draft: DraftProtocol; expiresAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  get(clinicId: string, journalId: number): DraftProtocol | null {
    const key = `${clinicId}:${journalId}`;
    const entry = this.drafts.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.drafts.delete(key);
      return null;
    }
    return entry.draft;
  }

  save(clinicId: string, draft: Omit<DraftProtocol, "status" | "updated_at">): DraftProtocol {
    this.sweep();
    const saved: DraftProtocol = {
      ...draft,
      status: "draft",
      updated_at: Math.floor(this.now() / 1000),
    };
    const key = `${clinicId}:${draft.journal_id}`;
    this.drafts.delete(key);
    this.drafts.set(key, { draft: saved, expiresAt: this.now() + DRAFT_TTL_MS });
    // Oldest first out: a flood of drafts can never grow memory without bound.
    while (this.drafts.size > MAX_DRAFTS) {
      const oldest = this.drafts.keys().next().value;
      if (oldest === undefined) break;
      this.drafts.delete(oldest);
    }
    return saved;
  }

  private sweep() {
    const now = this.now();
    for (const [key, entry] of this.drafts) if (entry.expiresAt <= now) this.drafts.delete(key);
  }
}

const stores = new WeakMap<object, ProtocolDraftStore>();

/** One store per running gateway (deps object), so test apps never share drafts. */
export function draftStoreFor(owner: object, now?: () => number): ProtocolDraftStore {
  let store = stores.get(owner);
  if (!store) {
    store = new ProtocolDraftStore(now);
    stores.set(owner, store);
  }
  return store;
}
