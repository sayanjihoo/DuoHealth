import { StyleSheet, View } from "react-native";
import { useBonuses } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { ListGroup } from "@/components/ListRow";
import { Card, Notice, SectionTitle } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { isApiError } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { colors, space } from "@/theme/tokens";

/** ТЗ 4.9: bonuses of the clinic in the ribbon — never summed across clinics. */
export default function Bonuses() {
  const { clinic } = useActiveClinic("records");
  const query = useBonuses(clinic?.id ?? null);
  const data = query.data;
  return (
    <Screen
      header={<ClinicRibbon purpose="records" topInset={false} />}
      topInset={false}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      {query.isLoading ? <LoadingState /> : null}
      {query.error ? (
        isApiError(query.error) && query.error.code === "CAPABILITY_UNAVAILABLE" ? (
          <Notice
            icon="construct-outline"
            title="Требует метода API MyDoc"
            body={query.error.message}
          />
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )
      ) : null}
      {data ? (
        <>
          <Card>
            <AppText variant="caption" tone="muted">
              Бонусы · {clinic?.name}
            </AppText>
            <AppText variant="title1">{data.balance.toLocaleString("ru-RU")}</AppText>
            <AppText variant="body" tone="muted">
              бонусов на счёте в этой клинике
            </AppText>
            {data.rules ? (
              <AppText variant="caption" tone="muted">
                {data.rules}
              </AppText>
            ) : null}
          </Card>
          <SectionTitle>История</SectionTitle>
          {data.history.length ? (
            <ListGroup>
              {data.history.map((h, i) => (
                <View key={`${h.day}-${i}`} style={styles.row}>
                  <View style={styles.flex}>
                    <AppText variant="body">{h.reason}</AppText>
                    <AppText variant="caption" tone="muted">
                      {formatDay(h.day)}
                    </AppText>
                  </View>
                  <AppText variant="bodyStrong" tone={h.amount >= 0 ? "success" : "danger"}>
                    {h.amount >= 0 ? "+" : ""}
                    {h.amount}
                  </AppText>
                </View>
              ))}
            </ListGroup>
          ) : (
            <EmptyState title="Начислений пока нет" />
          )}
          {data.mode === "demo" ? (
            <Notice title="Демо-данные" body="В API MyDoc пока нет метода бонусов." />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  flex: { flex: 1, gap: space.xxs },
});
