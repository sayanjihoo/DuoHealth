import { Linking, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { usePayments } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { ListGroup } from "@/components/ListRow";
import { Card, Notice, SectionTitle } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDay, formatMoney } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { colors, space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/**
 * Payments and fiscal receipts — always of ONE clinic, the one in the ribbon (ТЗ 4.10: finances
 * of clinics never mix). Online payment waits for a MyDoc method (Kaspi/WebKassa).
 */
export default function Payments() {
  const { clinic } = useActiveClinic("records");
  const query = usePayments(clinic?.id ?? null);
  const data = query.data;

  return (
    <Screen
      header={<ClinicRibbon purpose="records" topInset={false} />}
      topInset={false}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      {awaitingData(query) ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}

      {data ? (
        <>
          <Card>
            <AppText variant="caption" tone="muted">
              {tr("Всего оплачено · {{name}}", { name: clinic?.name })}
            </AppText>
            <AppText variant="title1">{formatMoney(data.totalPaid)}</AppText>
          </Card>

          <Button
            title={tr("Оплатить онлайн")}
            disabled={data.onlinePayment === "unavailable"}
            hint={
              data.onlinePayment === "unavailable"
                ? tr("Kaspi и WebKassa — после метода API MyDoc")
                : undefined
            }
          />

          <SectionTitle>{tr("Чеки")}</SectionTitle>
          {data.receipts.length === 0 ? (
            <EmptyState title={tr("Чеков пока нет")} />
          ) : (
            <ListGroup>
              {data.receipts.map((r) => (
                <Pressable
                  key={r.id}
                  disabled={!r.url}
                  onPress={() => r.url && void Linking.openURL(r.url)}
                  accessibilityRole={r.url ? "link" : "text"}
                  accessibilityLabel={tr("Чек {{number}}, {{v1}}, {{v2}}", {
                    number: r.number,
                    v1: formatMoney(r.amount),
                    v2: formatDay(r.day),
                  })}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && { backgroundColor: colors.primarySoft },
                  ]}
                >
                  <Ionicons name="receipt-outline" size={22} color={colors.primary} />
                  <View style={styles.main}>
                    <AppText variant="bodyStrong">
                      {tr("Чек № {{number}}", { number: r.number })}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {formatDay(r.day)} · {r.place.branchName}
                    </AppText>
                  </View>
                  <AppText variant="bodyStrong">{formatMoney(r.amount)}</AppText>
                  {r.url ? (
                    <Ionicons name="open-outline" size={18} color={colors.inkFaint} />
                  ) : null}
                </Pressable>
              ))}
            </ListGroup>
          )}

          <SectionTitle>{tr("История оплат")}</SectionTitle>
          {data.payments.length === 0 ? (
            <EmptyState title={tr("Оплат пока нет")} />
          ) : (
            <ListGroup>
              {data.payments.map((p) => (
                <View key={p.id} style={styles.row}>
                  <View style={styles.main}>
                    <AppText variant="body">
                      {p.kind === "refund" ? tr("Возврат") : tr("Оплата")}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {formatDay(p.day)} · {p.place.branchName}
                    </AppText>
                  </View>
                  <AppText variant="bodyStrong" tone={p.kind === "refund" ? "success" : "ink"}>
                    {p.kind === "refund" ? "+" : ""}
                    {formatMoney(p.amount)}
                  </AppText>
                </View>
              ))}
            </ListGroup>
          )}

          {clinic?.source === "mock" ? (
            <Notice
              title={tr("Демо-данные")}
              body={tr("Платежи и чеки из демо-МИС, не настоящие.")}
            />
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
    minHeight: 60,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  main: { flex: 1, gap: space.xxs },
});
