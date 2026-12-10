import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { NewPatientSchema, type NewPatient } from "@mydoc/shared";
import { colors, radius, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Field, PhoneField } from "./Field";
import { Segmented } from "./Segmented";
import { tr } from "@/i18n/tr";

export interface NewPatientDraft {
  fullName: string;
  /** ДД.ММ.ГГГГ as typed */
  birthDate: string;
  sex: "female" | "male" | null;
  resident: boolean;
  iin: string;
  passport: string;
  /** 10 local digits; empty = the login phone (signed-in patient only) */
  phone: string;
  consent: boolean;
}

export const EMPTY_PATIENT: NewPatientDraft = {
  fullName: "",
  birthDate: "",
  sex: null,
  resident: true,
  iin: "",
  passport: "",
  phone: "",
  consent: false,
};

type Errors = Partial<Record<keyof NewPatientDraft, string>>;

/** "15041992" or "15.04.1992" → "1992-04-15", or null if it is not a real past date. */
export function birthDateToIso(typed: string): string | null {
  const d = typed.replace(/\D/g, "");
  if (d.length !== 8) return null;
  const [day, month, year] = [Number(d.slice(0, 2)), Number(d.slice(2, 4)), Number(d.slice(4))];
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!real || year < 1900 || date.getTime() > Date.now()) return null;
  return `${d.slice(4)}-${d.slice(2, 4)}-${d.slice(0, 2)}`;
}

function maskBirthDate(text: string): string {
  const d = text.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join(".");
}

/**
 * Checks the draft with the same schema as the gateway. Returns the request part or field errors.
 * The phone may be omitted only when `loginPhone` is true (the gateway uses the login phone).
 */
export function validatePatient(
  draft: NewPatientDraft,
  loginPhone: boolean,
): { patient: NewPatient } | { errors: Errors } {
  const errors: Errors = {};
  const birthDate = birthDateToIso(draft.birthDate);
  if (!birthDate) errors.birthDate = tr("Дата рождения в формате ДД.ММ.ГГГГ");
  if (!draft.sex) errors.sex = tr("Укажите пол");
  if (draft.phone.length > 0 && draft.phone.length !== 10)
    errors.phone = tr("Номер полностью: +7 и 10 цифр");
  if (!draft.phone && !loginPhone) errors.phone = tr("Укажите номер WhatsApp");
  const parsed = NewPatientSchema.safeParse({
    fullName: draft.fullName,
    birthDate: birthDate ?? "0000-00-00",
    sex: draft.sex ?? "female",
    resident: draft.resident,
    ...(draft.resident ? { iin: draft.iin } : { passport: draft.passport }),
    ...(draft.phone ? { phone: `7${draft.phone}` } : {}),
    consent: draft.consent,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as keyof NewPatientDraft;
      if (field === "birthDate" || field === "sex") continue;
      errors[field] ??= tr(issue.message);
    }
  }
  if (Object.keys(errors).length || !parsed.success) return { errors };
  return { patient: parsed.data };
}

/**
 * The form of the first visit to a clinic (ТЗ 2.4): the clinic creates a card from it. The
 * patient's own data only; the app keeps nothing of it after the booking.
 */
export function NewPatientForm({
  value,
  onChange,
  errors,
  loginPhoneMasked,
}: {
  value: NewPatientDraft;
  onChange: (next: NewPatientDraft) => void;
  errors: Errors;
  /** Signed-in patient: the login phone (masked) is the default WhatsApp number. */
  loginPhoneMasked: string | null;
}) {
  const set = <K extends keyof NewPatientDraft>(key: K, v: NewPatientDraft[K]) =>
    onChange({ ...value, [key]: v });
  const [otherPhone, setOtherPhone] = useState(value.phone.length > 0 || !loginPhoneMasked);

  return (
    <View style={styles.form}>
      <AppText variant="caption" tone="muted">
        {tr(
          "В этой клинике у вас ещё нет карточки. Клиника заведёт её по этим данным; если карточка с таким ИИН уже есть, запись добавится в неё, а данные в ней не изменятся.",
        )}
      </AppText>
      <Field
        label={tr("Фамилия, имя, отчество")}
        value={value.fullName}
        onChangeText={(t) => set("fullName", t)}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        placeholder={tr("Иванова Анна Сергеевна")}
        error={errors.fullName}
      />
      <Field
        label={tr("Дата рождения")}
        value={value.birthDate}
        onChangeText={(t) => set("birthDate", maskBirthDate(t))}
        keyboardType="number-pad"
        placeholder={tr("ДД.ММ.ГГГГ")}
        maxLength={10}
        error={errors.birthDate}
      />
      <View style={styles.group}>
        <AppText variant="label" tone="muted">
          {tr("Пол")}
        </AppText>
        <Segmented
          value={value.sex ?? ("" as "female")}
          options={[
            { value: "female", label: tr("Женский") },
            { value: "male", label: tr("Мужской") },
          ]}
          onChange={(v) => set("sex", v)}
        />
        {errors.sex ? (
          <AppText variant="caption" tone="danger">
            {errors.sex}
          </AppText>
        ) : null}
      </View>
      <View style={styles.group}>
        <AppText variant="label" tone="muted">
          {tr("Документ")}
        </AppText>
        <Segmented
          value={value.resident ? "iin" : "passport"}
          options={[
            { value: "iin", label: tr("ИИН (резидент РК)") },
            { value: "passport", label: tr("Паспорт") },
          ]}
          onChange={(v) => set("resident", v === "iin")}
        />
      </View>
      {value.resident ? (
        <Field
          label={tr("ИИН")}
          value={value.iin}
          onChangeText={(t) => set("iin", t.replace(/\D/g, "").slice(0, 12))}
          keyboardType="number-pad"
          placeholder={tr("12 цифр")}
          maxLength={12}
          hint={tr("Клиника найдёт по нему вашу карточку, если она уже есть")}
          error={errors.iin}
        />
      ) : (
        <Field
          label={tr("Номер паспорта")}
          value={value.passport}
          onChangeText={(t) => set("passport", t)}
          autoCapitalize="characters"
          error={errors.passport}
        />
      )}
      {otherPhone ? (
        <PhoneField
          label={tr("Номер WhatsApp")}
          hint={tr("Сюда клиника пришлёт подтверждение и напоминание")}
          value={value.phone}
          onChangeDigits={(d) => set("phone", d)}
          error={errors.phone}
        />
      ) : (
        <View style={styles.group}>
          <AppText variant="label" tone="muted">
            {tr("Номер WhatsApp")}
          </AppText>
          <View style={styles.phoneRow}>
            <AppText variant="bodyStrong" style={styles.flex}>
              {tr("{{loginPhoneMasked}} — номер входа", { loginPhoneMasked })}
            </AppText>
            <Pressable onPress={() => setOtherPhone(true)} accessibilityRole="button" hitSlop={12}>
              <AppText variant="label" tone="primary">
                {tr("Другой номер")}
              </AppText>
            </Pressable>
          </View>
        </View>
      )}
      <Pressable
        onPress={() => set("consent", !value.consent)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: value.consent }}
        style={styles.consent}
      >
        <View style={[styles.box, value.consent && styles.boxOn]}>
          {value.consent ? <Ionicons name="checkmark" size={18} color={colors.surface} /> : null}
        </View>
        <AppText variant="caption" style={styles.flex}>
          {tr(
            "Согласен(на) на обработку моих персональных данных клиникой и MyDoc для записи на приём (Закон РК «О персональных данных и их защите»).",
          )}
        </AppText>
      </Pressable>
      {errors.consent ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {errors.consent}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: space.md },
  group: { gap: space.xs },
  phoneRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: touch },
  flex: { flex: 1 },
  consent: { flexDirection: "row", gap: space.md, alignItems: "flex-start", minHeight: touch },
  box: {
    width: 26,
    height: 26,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.inkFaint,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});
