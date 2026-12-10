import { StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useFiles, useVisit } from "@/api/patient";
import { FileList } from "@/components/FileList";
import { AppText } from "@/components/AppText";
import { Card, Notice } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { ErrorState, LoadingState } from "@/components/States";
import { formatDayLong } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { colors, space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/** Protocol of a past visit (ТЗ 4.5): groups from MyDoc /patientseeing, shown as plain text. */
export default function VisitScreen() {
  const params = useLocalSearchParams<{ clinicId: string; id: string }>();
  const query = useVisit(params.clinicId, Number(params.id));
  const { accentOf } = useActiveClinic("records");
  const v = query.data?.visit;
  const files = useFiles(params.clinicId);
  // ТЗ 6: files are shown at the visit they belong to (same day and branch).
  const attached = v
    ? [
        ...(files.data?.documents ?? []),
        ...(files.data?.labResults ?? []),
        ...(files.data?.media ?? []),
      ].filter((f) => f.day === v.day && f.place.branchId === v.place.branchId)
    : [];

  return (
    <Screen topInset={false} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {awaitingData(query) ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {v ? (
        <>
          <Card accent={accentOf(v.place.clinicId)}>
            <AppText variant="title3">
              {formatDayLong(v.day)}, {v.time}
            </AppText>
            <AppText variant="bodyStrong">{v.doctor.name}</AppText>
            <AppText variant="caption" tone="muted">
              {[v.doctor.position, `${v.place.clinicName}, ${v.place.branchName}`]
                .filter(Boolean)
                .join(" · ")}
            </AppText>
          </Card>

          {v.place.source === "mock" ? (
            <Notice
              title={tr("Демо-данные")}
              body={tr("Текст протокола вымышленный и не является медицинским документом.")}
            />
          ) : null}

          {attached.length ? (
            <View style={styles.files}>
              <AppText variant="title3">{tr("Файлы приёма")}</AppText>
              <FileList files={attached} showDate={false} />
            </View>
          ) : null}

          <View style={styles.groups}>
            {v.groups.map((g, i) => (
              <View key={`${g.title}-${i}`} style={styles.group}>
                <AppText variant="label" tone="muted" accessibilityRole="header">
                  {g.title.toUpperCase()}
                </AppText>
                <AppText variant="body" selectable>
                  {g.text}
                </AppText>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  groups: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
    gap: space.lg,
  },
  group: { gap: space.xs },
  files: { gap: space.sm },
});
