import { isMyDocDate } from "./time";

/** Minimal template shape shared by the mock, the gateway and the app's form renderer. */
export interface TemplateLike {
  sections: {
    fields: {
      id: string;
      type: "text" | "textarea" | "number" | "select" | "multiselect" | "checkbox" | "date";
      required: boolean;
      options?: string[] | undefined;
    }[];
  }[];
}

export function isEmptyValue(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/**
 * Checks protocol values against the template (ТЗ 5.8: keep structure, fields and «required»).
 * A draft may be incomplete; a final protocol needs every required field. Unknown field ids are
 * rejected so nothing outside the template reaches the MIS. Returns field id → Russian message.
 */
export function validateProtocolValues(
  template: TemplateLike,
  values: Record<string, unknown>,
  status: "draft" | "final",
): Record<string, string> {
  const errors: Record<string, string> = {};
  const known = new Set<string>();
  for (const section of template.sections) {
    for (const field of section.fields) {
      known.add(field.id);
      const value = values[field.id];
      if (isEmptyValue(value)) {
        if (status === "final" && field.required && field.type !== "checkbox")
          errors[field.id] = "Обязательное поле";
        continue;
      }
      switch (field.type) {
        case "text":
        case "textarea":
          if (typeof value !== "string" || value.length > 5000)
            errors[field.id] = "Текст до 5000 символов";
          break;
        case "number":
          if (typeof value !== "number" || !Number.isFinite(value))
            errors[field.id] = "Нужно число";
          break;
        case "checkbox":
          if (typeof value !== "boolean") errors[field.id] = "Нужно да/нет";
          break;
        case "date":
          if (typeof value !== "string" || !isMyDocDate(value))
            errors[field.id] = "Дата в формате ГГГГ-ММ-ДД";
          break;
        case "select":
          if (typeof value !== "string" || !field.options?.includes(value))
            errors[field.id] = "Выберите из списка";
          break;
        case "multiselect":
          if (
            !Array.isArray(value) ||
            !value.every((v) => typeof v === "string" && field.options?.includes(v))
          ) {
            errors[field.id] = "Выберите из списка";
          }
          break;
      }
    }
  }
  for (const id of Object.keys(values)) if (!known.has(id)) errors[id] = "Поля нет в шаблоне";
  return errors;
}
