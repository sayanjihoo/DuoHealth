import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useVisits } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { Card, Notice } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { Segmented } from "@/components/Segmented";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDay } from "@/lib/format";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";

type Tab = "visits" | "labs" | "docs";

/**
 * Medical record of the clinic in the ribbon (ТЗ 4.4–4.8). Visits and protocols come from
 * /patient-seeing (live). Lab results, documents and media have no MyDoc API method yet — the
 * screen says so instead of showing invented data.
 */
export default function Records() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("visits");
  const { clinic, branch, accent } = useActiveClinic("records");
  const query = useVisits(clinic?.id ?? null);
  const visits = (query.data?.visits ?? []).filter(
    (v) => !branch || v.place.branchId === branch.id,
  );

  return (
    <Screen
      header={<ClinicRibbon purpose="records" />}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      <AppText variant="title2" accessibilityRole="header">
        Медкарта
      </AppText>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: "visits", label: "Приёмы" },
          { value: "labs", label: "Анализы" },
          { value: "docs", label: "Документы" },
        ]}
      />

      {tab === "visits" ? (
        <>
          {query.isLoading ? <LoadingState /> : null}
          {query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : null}
          {query.isSuccess && visits.length === 0 ? (
            <EmptyState
              title="Приёмов с протоколами пока нет"
              body="После приёма здесь появится заключение врача из МИС клиники."
            />
          ) : null}
          <View style={styles.list}>
            {visits.map((v) => (
              <Card
                key={v.id}
                accent={accent}
                onPress={() =>
                  router.push({
                    pathname: "/visit/[clinicId]/[id]",
                    params: { clinicId: v.place.clinicId, id: String(v.id) },
                  })
                }
                accessibilityLabel={`Приём ${formatDay(v.day)}, ${v.doctor.name}`}
              >
                <AppText variant="title3">{formatDay(v.day, { withWeekday: true })}</AppText>
                <AppText variant="bodyStrong">{v.doctor.name}</AppText>
                <AppText variant="caption" tone="muted">
                  {[v.doctor.position, v.place.branchName].filter(Boolean).join(" · ")}
                </AppText>
                {v.sections.length ? (
                  <AppText variant="caption" tone="primary">
                    {v.sections.join(" · ")}
                  </AppText>
                ) : null}
              </Card>
            ))}
          </View>
        </>
      ) : (
        <Notice
          icon="construct-outline"
          title="Требует метода API MyDoc"
          body={
            tab === "labs"
              ? "В текущем API MyDoc нет метода для анализов и их файлов. Когда он появится, результаты будут здесь — с датой, клиникой и файлом."
              : "В текущем API MyDoc нет методов для документов, фото и видео исследований. Раздел заработает, когда MyDoc добавит эти методы."
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: space.md } });
