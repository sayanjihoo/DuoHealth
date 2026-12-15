import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { authApi, useHealth, useSignIn } from "@/api/queries";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { DEMO_PASSWORD, DEMO_PATIENTS, DemoAccounts } from "@/components/DemoAccounts";
import { PasswordField, PhoneField } from "@/components/Field";
import { Screen } from "@/components/Screen";
import { ErrorState } from "@/components/States";
import { isApiError } from "@/lib/api";
import { SHOW_DEMO_ACCOUNTS } from "@/lib/config";
import { N_, tr } from "@/i18n/tr";

const schema = z.object({
  phone: z.string().length(10, N_("Введите номер полностью: +7 и 10 цифр")),
  password: z.string().min(1, N_("Введите пароль")),
});
type Form = z.infer<typeof schema>;

export default function PatientLogin() {
  const { t } = useTranslation();
  const signIn = useSignIn();
  const health = useHealth();
  const { control, handleSubmit, setValue, formState } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { phone: "", password: "" },
  });

  const login = useMutation({
    mutationFn: ({ phone, password }: Form) => authApi.patientLogin(`7${phone}`, password),
    onSuccess: signIn,
  });
  // Wrong credentials are shown under the form; other failures get the retry block.
  const credentialsError =
    isApiError(login.error) && login.error.code === "UNAUTHORIZED"
      ? login.error.message
      : undefined;
  const submit = () => void handleSubmit((values) => login.mutate(values))();

  return (
    <Screen topInset={false} narrow>
      <AppText variant="title1" accessibilityRole="header">
        {t("login.patientTitle")}
      </AppText>
      <Controller
        control={control}
        name="phone"
        render={({ field }) => (
          <PhoneField
            value={field.value}
            onChangeDigits={field.onChange}
            onBlur={field.onBlur}
            hint={t("login.phoneHint")}
            error={formState.errors.phone?.message && tr(formState.errors.phone.message)}
            returnKeyType="next"
          />
        )}
      />
      <Controller
        control={control}
        name="password"
        render={({ field }) => (
          <PasswordField
            label={t("login.password")}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            hint={
              health.data && health.data.authProvider !== "demo"
                ? t("login.patientPasswordHintClinic")
                : t("login.patientPasswordHint")
            }
            error={
              formState.errors.password?.message
                ? tr(formState.errors.password.message)
                : credentialsError
            }
            returnKeyType="go"
            onSubmitEditing={submit}
          />
        )}
      />
      {login.error && !credentialsError ? <ErrorState error={login.error} /> : null}
      <Button title={t("login.submit")} loading={login.isPending} onPress={submit} />
      {SHOW_DEMO_ACCOUNTS ? (
        <DemoAccounts
          accounts={DEMO_PATIENTS}
          onPick={(a) => {
            setValue("phone", a.phone, { shouldValidate: true });
            setValue("password", DEMO_PASSWORD, { shouldValidate: true });
          }}
        />
      ) : null}
    </Screen>
  );
}
