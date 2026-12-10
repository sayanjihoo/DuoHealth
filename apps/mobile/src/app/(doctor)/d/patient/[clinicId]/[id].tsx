import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { HistoryVisit } from "@mydoc/shared";
import { usePatientHistory } from "@/api/doctor";
import { AppText } from "@/components/AppText";
import { Card, InfoRow, SectionTitle, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { Segmented } from "@/components/Segmented";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDay, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { colors, space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/** ТЗ 5.3–5.5: card within the doctor's rights and history of visits in this clinic. */
export default function DoctorPatient() {
  const params = useLocalSearchParams<{ clinicId: string; id: string }>();
  const query = usePatientHistory(params.clinicId, Number(params.id));
  const { accentOf } = useActiveClinic("records");
  const [tab, setTab] = useState<"visits" | "appointments">("visits");
  const data = query.data;

  return (
    <Screen topInset={false} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {awaitingData(query) ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {data ? (
        <>
          <Card accent={accentOf(params.clinicId)}>
            <AppText variant="title3">{data.patient.name}</AppText>
            <View style={styles.rows}>
              {data.patient.birthDate ? (
                <InfoRow
                  label={tr("Дата рождения")}
                  value={`${formatDay(data.patient.birthDate)}${data.patient.age !== null ? tr(" ({{age}} лет)", { age: data.patient.age }) : ""}`}
                />
              ) : null}
              {data.patient.sex ? (
                <InfoRow
                  label={tr("Пол")}
                  value={data.patient.sex === "female" ? tr("женский") : tr("мужской")}
                />
              ) : null}
              {data.patient.phone ? (
                <InfoRow label={tr("Телефон")} value={data.patient.phone} />
              ) : null}
              {data.patient.iinMasked ? (
                <InfoRow label={tr("ИИН")} value={data.patient.iinMasked} />
              ) : null}
            </View>
          </Card>

          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: "visits", label: tr("Приёмы ({{length}})", { length: data.visits.length }) },
              {
                value: "appointments",
                label: tr("Записи ({{length}})", { length: data.appointments.length }),
              },
            ]}
          />

          {tab === "visits" ? (
            data.visits.length ? (
              data.visits.map((v) => <VisitCard key={v.id} visit={v} />)
            ) : (
              <EmptyState title={tr("Протоколов в этой клинике нет")} />
            )
          ) : (
            <View style={styles.list}>
              <SectionTitle>{tr("Все записи в клинике")}</SectionTitle>
              {data.appointments.map((a) => (
                <Card key={a.id}>
                  <View style={styles.between}>
                    <AppText variant="bodyStrong">
                      {formatDay(a.day, { withWeekday: true })}, {a.timeFrom}
                    </AppText>
                    <StatusChip label={tr(STATUS_LABEL[a.status])} tone={STATUS_TONE[a.status]} />
                  </View>
                  <AppText variant="caption" tone="muted">
                    {a.doctor.name} · {a.services.join(", ")} · {a.place.branchName}
                  </AppText>
                </Card>
              ))}
            </View>
          )}
        </>
      ) : null}
    </Screen>
  );
}

/** A visit collapses to doctor and date; tap opens the protocol groups. */
function VisitCard({ visit: v }: { visit: HistoryVisit }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.visit}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.visitHead}
      >
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{formatDay(v.day, { withWeekday: true })}</AppText>
          <AppText variant="caption" tone="muted">
            {[v.doctor.name, v.doctor.position, v.place.branchName].filter(Boolean).join(" · ")}
          </AppText>
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={20} color={colors.inkMuted} />
      </Pressable>
      {open ? (
        <View style={styles.groups}>
          {v.groups.map((g, i) => (
            <View key={`${g.title}-${i}`} style={styles.group}>
              <AppText variant="label" tone="muted">
                {g.title.toUpperCase()}
              </AppText>
              <AppText variant="body" selectable>
                {g.text}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { marginTop: space.xs, gap: space.xxs },
  list: { gap: space.sm },
  between: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: space.sm,
    flexWrap: "wrap",
  },
  visit: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: "hidden",
  },
  visitHead: {
    flexDirection: "row",
    alignItems: "center",
    padding: space.lg,
    gap: space.md,
    minHeight: 56,
  },
  flex: { flex: 1, gap: space.xxs },
  groups: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md },
  group: { gap: space.xs },
});
