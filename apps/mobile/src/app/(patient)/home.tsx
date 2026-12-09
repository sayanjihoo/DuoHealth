import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { AppText } from "@/components/AppText";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { ListGroup, ListRow } from "@/components/ListRow";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState } from "@/components/States";
import { useActiveClinic } from "@/state/useActiveClinic";
import { useSession } from "@/state/session";
import { space } from "@/theme/tokens";

export default function PatientHome() {
  const { t } = useTranslation();
  const router = useRouter();
  const me = useSession((s) => s.me);
  const { query, clinics } = useActiveClinic("records");
  const firstName = me?.displayName.split(" ")[1] ?? me?.displayName ?? "";

  return (
    <Screen
      header={<ClinicRibbon purpose="records" />}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      <AppText variant="title2" accessibilityRole="header">
        {t("patient.greeting", { name: firstName })}
      </AppText>

      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.isSuccess && clinics.length === 0 ? (
        <EmptyState
          title={t("clinic.none")}
          body={t("clinic.noneHint")}
          action={{ title: t("patient.book"), onPress: () => router.push("/book") }}
        />
      ) : null}

      <View style={styles.section}>
        <AppText variant="title3">{t("patient.nextVisit")}</AppText>
        <EmptyState
          title={t("patient.noVisits")}
          body={t("common.soon")}
          action={{ title: t("patient.book"), onPress: () => router.push("/book") }}
        />
      </View>

      <ListGroup>
        <ListRow title={t("patient.myAppointments")} onPress={() => router.push("/appointments")} />
        <ListRow title={t("patient.tabs.records")} onPress={() => router.push("/records")} />
        <ListRow title={t("profile.payments")} detail={t("common.soon")} disabled />
      </ListGroup>
    </Screen>
  );
}

const styles = StyleSheet.create({ section: { gap: space.sm } });
