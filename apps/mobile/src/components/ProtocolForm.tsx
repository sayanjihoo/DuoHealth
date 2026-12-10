import { Pressable, StyleSheet, Switch, View } from "react-native";
import type { ProtocolTemplate, TemplateField } from "@mydoc/shared";
import { colors, radius, space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Field } from "./Field";
import { Chip } from "./Pieces";
import { tr } from "@/i18n/tr";

export type ProtocolValues = Record<string, string | number | boolean | string[] | null>;

/** Template defaults → initial values (ТЗ 5.8: keep the template's structure and defaults). */
export function initialValues(template: ProtocolTemplate): ProtocolValues {
  const values: ProtocolValues = {};
  for (const f of template.sections.flatMap((s) => s.fields)) {
    if (f.default !== undefined) values[f.id] = f.default;
  }
  return values;
}

/**
 * Universal renderer of a MyDoc protocol template: sections → fields of seven types, «*» for
 * required ones, the template's hints and units. Values stay in memory only.
 */
export function ProtocolForm({
  template,
  values,
  errors,
  readOnly,
  onChange,
}: {
  template: ProtocolTemplate;
  values: ProtocolValues;
  errors: Record<string, string>;
  readOnly?: boolean;
  onChange: (id: string, value: ProtocolValues[string]) => void;
}) {
  return (
    <View style={styles.root}>
      {template.sections.map((section) => (
        <View key={section.id} style={styles.section}>
          <AppText variant="title3" accessibilityRole="header">
            {section.title}
          </AppText>
          {section.fields.map((field) => (
            <FieldView
              key={field.id}
              field={field}
              value={values[field.id] ?? null}
              error={errors[field.id]}
              readOnly={Boolean(readOnly)}
              onChange={(v) => onChange(field.id, v)}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function labelOf(field: TemplateField) {
  return `${field.label}${field.unit ? `, ${field.unit}` : ""}${field.required ? " *" : ""}`;
}

function FieldView({
  field,
  value,
  error,
  readOnly,
  onChange,
}: {
  field: TemplateField;
  value: ProtocolValues[string];
  error: string | undefined;
  readOnly: boolean;
  onChange: (value: ProtocolValues[string]) => void;
}) {
  const label = labelOf(field);
  switch (field.type) {
    case "text":
    case "textarea":
    case "date":
      return (
        <Field
          label={label}
          hint={field.type === "date" ? (field.hint ?? tr("Например, 2026-12-24")) : field.hint}
          error={error}
          value={typeof value === "string" ? value : ""}
          editable={!readOnly}
          multiline={field.type === "textarea"}
          placeholder={field.type === "date" ? tr("ГГГГ-ММ-ДД") : undefined}
          style={field.type === "textarea" ? styles.textarea : undefined}
          onChangeText={(text) => onChange(text === "" ? null : text)}
        />
      );
    case "number":
      return (
        <Field
          label={label}
          hint={field.hint}
          error={error}
          keyboardType="decimal-pad"
          editable={!readOnly}
          value={typeof value === "number" ? String(value) : typeof value === "string" ? value : ""}
          onChangeText={(text) => {
            const normalized = text.replace(",", ".");
            if (normalized === "") return onChange(null);
            const n = Number(normalized);
            // keep "36." while typing; validation catches anything that is not a number
            onChange(Number.isFinite(n) && !normalized.endsWith(".") ? n : normalized);
          }}
        />
      );
    case "checkbox":
      return (
        <Pressable
          onPress={() => !readOnly && onChange(!(value === true))}
          accessibilityRole="switch"
          accessibilityState={{ checked: value === true, disabled: readOnly }}
          accessibilityLabel={label}
          style={styles.switchRow}
        >
          <AppText variant="body" style={styles.flex}>
            {label}
          </AppText>
          <Switch
            value={value === true}
            disabled={readOnly}
            onValueChange={(v) => onChange(v)}
            trackColor={{ true: colors.primary, false: colors.line }}
          />
        </Pressable>
      );
    case "select":
    case "multiselect": {
      const multi = field.type === "multiselect";
      const selected = multi ? (Array.isArray(value) ? value : []) : value;
      return (
        <View style={styles.choice}>
          <AppText variant="label" tone="muted">
            {label}
          </AppText>
          <View style={styles.chips}>
            {(field.options ?? []).map((option) => {
              const on = multi ? (selected as string[]).includes(option) : selected === option;
              return (
                <Chip
                  key={option}
                  label={option}
                  selected={on}
                  disabled={readOnly && !on}
                  onPress={() => {
                    if (readOnly) return;
                    if (!multi) return onChange(on ? null : option);
                    const list = selected as string[];
                    onChange(on ? list.filter((x) => x !== option) : [...list, option]);
                  }}
                />
              );
            })}
          </View>
          {error ? (
            <AppText variant="caption" tone="danger">
              {error}
            </AppText>
          ) : field.hint ? (
            <AppText variant="caption" tone="muted">
              {field.hint}
            </AppText>
          ) : null}
        </View>
      );
    }
  }
}

const styles = StyleSheet.create({
  root: { gap: space.xl },
  section: {
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
  },
  textarea: { minHeight: 96, textAlignVertical: "top", paddingTop: space.sm },
  switchRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48 },
  flex: { flex: 1 },
  choice: { gap: space.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
