import { StyleSheet, View } from "react-native";
import { useProfile } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { Card, InfoRow, Notice } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { ErrorState, LoadingState } from "@/components/States";
import { formatDay } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";

/** ТЗ 4.1: the patient's card in every clinic. View only — the MIS has no edit method yet. */
export default function Profile() {
  const query = useProfile();
  const { accentOf } = useActiveClinic("records");
  const data = query.data;
  return (
    <Screen topInset={false} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {query.isLoading ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      <View style={styles.list}>
        {data?.cards.map((c) => (
          <Card key={c.clinicId} accent={accentOf(c.clinicId)}>
            <AppText variant="caption" tone="muted">
              {c.clinicName}
            </AppText>
            <AppText variant="title3">{c.fullName}</AppText>
            <View style={styles.rows}>
              {c.birthDate ? (
                <InfoRow label="Дата рождения" value={formatDay(c.birthDate)} />
              ) : null}
              {c.sex ? (
                <InfoRow label="Пол" value={c.sex === "female" ? "женский" : "мужской"} />
              ) : null}
              {c.phone ? <InfoRow label="Телефон" value={c.phone} /> : null}
              {c.iinMasked ? <InfoRow label="ИИН" value={c.iinMasked} /> : null}
              {c.address ? <InfoRow label="Адрес" value={c.address} /> : null}
            </View>
          </Card>
        ))}
      </View>
      {data && !data.editable ? (
        <Notice
          icon="create-outline"
          title="Как изменить данные"
          body="Данные карточки хранятся в МИС клиники. Чтобы исправить их, обратитесь в регистратуру — в API MyDoc пока нет метода правки."
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  rows: { marginTop: space.xs, gap: space.xxs },
});
