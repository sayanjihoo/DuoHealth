import { useState } from "react";
import { Platform, Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { useTranslation } from "react-i18next";
import { scaleTextStyle, useTextScale } from "@/state/textSize";
import { colors, fonts, radius, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";
import { tr } from "@/i18n/tr";

export interface FieldProps extends TextInputProps {
  label: string;
  hint?: string;
  error?: string | undefined;
  /** Fixed text before the input, e.g. "+7". */
  prefix?: string;
  trailing?: React.ReactNode;
}

export function Field({ label, hint, error, prefix, trailing, style, ...props }: FieldProps) {
  const [focused, setFocused] = useState(false);
  const scale = useTextScale();
  return (
    <View style={styles.wrap}>
      <AppText variant="label" tone="muted">
        {label}
      </AppText>
      <View
        style={[
          styles.box,
          focused && { borderColor: colors.primary, borderWidth: 2 },
          error ? { borderColor: colors.danger, borderWidth: 2 } : null,
        ]}
      >
        {prefix ? (
          <AppText variant="title3" style={styles.prefix}>
            {prefix}
          </AppText>
        ) : null}
        <TextInput
          placeholderTextColor={colors.inkFaint}
          accessibilityLabel={label}
          accessibilityHint={hint}
          {...props}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          style={scaleTextStyle([styles.input, style], scale)}
        />
        {trailing}
      </View>
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" tone="muted">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

/** Formats 10 local digits as "7XX XXX XX XX". */
export function formatLocalPhone(digits: string): string {
  const d = digits.slice(0, 10);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 8), d.slice(8, 10)].filter(Boolean).join(" ");
}

/** Phone input with a fixed +7 prefix. Value = up to 10 local digits. */
export function PhoneField({
  value,
  onChangeDigits,
  ...props
}: Omit<FieldProps, "value" | "onChangeText" | "label"> & {
  value: string;
  onChangeDigits: (d: string) => void;
  label?: string;
}) {
  const { t } = useTranslation();
  return (
    <Field
      label={props.label ?? t("login.phone")}
      prefix="+7"
      keyboardType="phone-pad"
      textContentType="telephoneNumber"
      autoComplete="tel"
      placeholder="7XX XXX XX XX"
      maxLength={13}
      {...props}
      value={formatLocalPhone(value)}
      onChangeText={(text) => {
        let digits = text.replace(/\D/g, "");
        // Pasted "+7 7XX…" or "8 7XX…" — drop the country/trunk prefix.
        if (digits.length === 11 && (digits.startsWith("7") || digits.startsWith("8")))
          digits = digits.slice(1);
        onChangeDigits(digits.slice(0, 10));
      }}
    />
  );
}

export function PasswordField(props: Omit<FieldProps, "secureTextEntry" | "trailing">) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  return (
    <Field
      {...props}
      secureTextEntry={!visible}
      autoCapitalize="none"
      autoCorrect={false}
      textContentType="password"
      autoComplete="password"
      trailing={
        <Pressable
          onPress={() => setVisible((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={visible ? t("login.hidePassword") : t("login.showPassword")}
          hitSlop={12}
          style={styles.toggle}
        >
          <AppText variant="label" tone="primary">
            {visible ? tr("Скрыть") : tr("Показать")}
          </AppText>
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  box: {
    minHeight: touch + 4,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    paddingHorizontal: space.md,
  },
  prefix: { marginRight: space.sm },
  input: {
    flex: 1,
    // lets the field shrink next to «Показать» at large text (web inputs have a fixed width)
    minWidth: 0,
    minHeight: touch,
    fontFamily: fonts.medium,
    fontSize: 19,
    color: colors.ink,
    paddingVertical: space.sm,
    // the box draws the focus ring; the browser's own outline doubled it on web
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null),
  },
  toggle: {
    minHeight: touch,
    minWidth: touch,
    paddingLeft: space.sm,
    alignItems: "center",
    justifyContent: "center",
  },
});
