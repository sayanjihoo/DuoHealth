import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import type { Role } from "@mydoc/shared";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Screen } from "@/components/Screen";
import { ErrorState } from "@/components/States";
import { useSwitchRole } from "@/api/queries";
import { useSession } from "@/state/session";

/** ТЗ 2.3: a person who is both doctor and patient chooses the role after login. */
export default function ChooseRole() {
  const { t } = useTranslation();
  const router = useRouter();
  const me = useSession((s) => s.me);
  const markRoleChosen = useSession((s) => s.markRoleChosen);
  const switchRole = useSwitchRole();

  const choose = async (role: Role) => {
    if (me?.activeRole !== role) await switchRole.mutateAsync(role);
    markRoleChosen();
    router.replace("/");
  };

  return (
    <Screen narrow>
      <AppText variant="title1" accessibilityRole="header">
        {t("role.title")}
      </AppText>
      <AppText variant="body" tone="muted">
        {t("role.subtitle")}
      </AppText>
      {me?.roles.includes("doctor") ? (
        <Button
          title={t("role.doctor")}
          hint={t("role.doctorHint")}
          variant={me.activeRole === "doctor" ? "primary" : "secondary"}
          loading={switchRole.isPending && switchRole.variables === "doctor"}
          onPress={() => void choose("doctor")}
        />
      ) : null}
      {me?.roles.includes("patient") ? (
        <Button
          title={t("role.patient")}
          hint={t("role.patientHint")}
          variant={me.activeRole === "patient" ? "primary" : "secondary"}
          loading={switchRole.isPending && switchRole.variables === "patient"}
          onPress={() => void choose("patient")}
        />
      ) : null}
      {switchRole.error ? <ErrorState error={switchRole.error} /> : null}
    </Screen>
  );
}
