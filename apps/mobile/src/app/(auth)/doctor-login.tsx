import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPhone } from "@mydoc/shared";
import { authApi, useHealth, useSignIn } from "@/api/queries";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { DEMO_DOCTORS, DEMO_PASSWORD, DemoAccounts } from "@/components/DemoAccounts";
import { SHOW_DEMO_ACCOUNTS } from "@/lib/config";
import { Field, PasswordField, PhoneField } from "@/components/Field";
import { Screen } from "@/components/Screen";
import { Segmented } from "@/components/Segmented";
import { ErrorState } from "@/components/States";
import { isApiError } from "@/lib/api";
import { fonts } from "@/theme/tokens";

type Method = "password" | "otp";
const RESEND_AFTER_SEC = 60;

export default function DoctorLogin() {
  const { t } = useTranslation();
  const signIn = useSignIn();
  const health = useHealth();
  // WhatsApp codes exist only in the demo; the MIS has no such method yet.
  const otpAvailable = health.data?.authProvider === "demo";
  const [method, setMethod] = useState<Method>("password");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [demoHint, setDemoHint] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [phoneError, setPhoneError] = useState<string>();

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const fullPhone = `7${phone}`;
  const checkPhone = () => {
    const ok = phone.length === 10;
    setPhoneError(ok ? undefined : t("login.invalidPhone"));
    return ok;
  };

  const passwordLogin = useMutation({
    mutationFn: () => authApi.doctorLogin(fullPhone, password),
    onSuccess: signIn,
  });
  const requestOtp = useMutation({
    mutationFn: () => authApi.requestOtp(fullPhone),
    onSuccess: (res) => {
      setOtpSentTo(fullPhone);
      setDemoHint(res.demoHint ?? null);
      setResendIn(RESEND_AFTER_SEC);
      setCode("");
    },
  });
  const verifyOtp = useMutation({
    mutationFn: () => authApi.verifyOtp(fullPhone, code),
    onSuccess: signIn,
  });

  const active = method === "password" ? passwordLogin : otpSentTo ? verifyOtp : requestOtp;
  const inlineError =
    isApiError(active.error) && active.error.code === "UNAUTHORIZED"
      ? active.error.message
      : undefined;

  return (
    <Screen topInset={false} narrow>
      <AppText variant="title1" accessibilityRole="header">
        {t("login.doctorTitle")}
      </AppText>
      {otpAvailable ? (
        <Segmented<Method>
          value={method}
          onChange={(m) => {
            setMethod(m);
            setOtpSentTo(null);
          }}
          options={[
            { value: "password", label: t("login.tabPassword") },
            { value: "otp", label: t("login.tabOtp") },
          ]}
        />
      ) : null}

      {method === "otp" && otpSentTo ? (
        <>
          <AppText variant="body" tone="muted">
            {t("login.codeSent", { phone: formatPhone(otpSentTo) })}
          </AppText>
          {demoHint ? (
            <AppText variant="label" tone="primary">
              {demoHint}
            </AppText>
          ) : null}
          <Field
            label={t("login.code")}
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={6}
            error={inlineError}
            style={{ fontFamily: fonts.bold, fontSize: 28, letterSpacing: 8 }}
            onSubmitEditing={() => code.length === 6 && verifyOtp.mutate()}
          />
          <Button
            title={t("login.submit")}
            loading={verifyOtp.isPending}
            disabled={code.length !== 6}
            onPress={() => verifyOtp.mutate()}
          />
          <Button
            title={resendIn > 0 ? t("login.resendIn", { seconds: resendIn }) : t("login.resend")}
            variant="quiet"
            disabled={resendIn > 0 || requestOtp.isPending}
            onPress={() => requestOtp.mutate()}
          />
          <Button
            title={t("login.changePhone")}
            variant="quiet"
            onPress={() => setOtpSentTo(null)}
          />
        </>
      ) : (
        <>
          <PhoneField
            value={phone}
            onChangeDigits={setPhone}
            hint={t("login.phoneHint")}
            error={phoneError}
          />
          {method === "password" ? (
            <>
              <PasswordField
                label={t("login.password")}
                value={password}
                onChangeText={setPassword}
                hint={t("login.doctorPasswordHint")}
                error={inlineError}
                onSubmitEditing={() => checkPhone() && passwordLogin.mutate()}
              />
              <Button
                title={t("login.submit")}
                loading={passwordLogin.isPending}
                disabled={!password}
                onPress={() => checkPhone() && passwordLogin.mutate()}
              />
            </>
          ) : (
            <Button
              title={t("login.getCode")}
              loading={requestOtp.isPending}
              onPress={() => checkPhone() && requestOtp.mutate()}
            />
          )}
        </>
      )}

      {active.error && !inlineError ? <ErrorState error={active.error} /> : null}

      {SHOW_DEMO_ACCOUNTS ? (
        <DemoAccounts
          accounts={DEMO_DOCTORS}
          onPick={(a) => {
            setPhone(a.phone);
            setPhoneError(undefined);
            setPassword(DEMO_PASSWORD);
            setOtpSentTo(null);
          }}
        />
      ) : null}
    </Screen>
  );
}
