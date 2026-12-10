import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useSignOut, useSwitchRole } from "@/api/queries";
import { useSession } from "@/state/session";
import { space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { LanguageSwitch } from "./LanguageSwitch";
import { ListGroup, ListRow } from "./ListRow";
import { Screen } from "./Screen";
import { TextSizeSwitch } from "./TextSizeSwitch";
import { ErrorState } from "./States";

/** Profile for both roles: who I am, my clinics in this role, role switch, sign out. */
export function ProfileView({ extraRows }: { extraRows?: React.ReactNode }) {
  const { t } = useTranslation();
  const router = useRouter();
  const me = useSession((s) => s.me);
  const switchRole = useSwitchRole();
  const signOut = useSignOut();
  if (!me) return null;
  const otherRole = me.roles.find((r) => r !== me.activeRole);

  return (
    <Screen>
      <View style={styles.head}>
        <AppText variant="title2" accessibilityRole="header">
          {me.displayName}
        </AppText>
        <AppText variant="body" tone="muted">
          {me.activeRole === "doctor" ? t("role.doctor") : t("role.patient")}, {me.phoneMasked}
        </AppText>
      </View>

      <View style={styles.section}>
        <AppText variant="title3">{t("profile.clinics")}</AppText>
        <ListGroup>
          {me.memberships.length ? (
            me.memberships.map((m) => <ListRow key={m.clinicId} title={m.clinicName} />)
          ) : (
            <ListRow title={t("clinic.none")} />
          )}
        </ListGroup>
      </View>

      {extraRows ? <ListGroup>{extraRows}</ListGroup> : null}

      <LanguageSwitch />
      <TextSizeSwitch />

      <ListGroup>
        {otherRole ? (
          <ListRow
            title={t("role.switch")}
            detail={otherRole === "doctor" ? t("role.doctorHint") : t("role.patientHint")}
            tone="primary"
            onPress={() => switchRole.mutate(otherRole, { onSuccess: () => router.replace("/") })}
          />
        ) : null}
        <ListRow title={t("common.signOut")} tone="danger" onPress={() => void signOut()} />
      </ListGroup>
      {switchRole.error ? <ErrorState error={switchRole.error} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { gap: space.xs },
  section: { gap: space.sm },
});
