import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useFiles, useVisits } from "@/api/patient";
import { FileList } from "@/components/FileList";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { Card, Notice } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { Segmented } from "@/components/Segmented";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDay } from "@/lib/format";
import { isApiError } from "@/lib/api";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

type Tab = "visits" | "labs" | "docs" | "media";

/**
 * Medical record of the clinic in the ribbon (ТЗ 4.4–4.8). Visits and protocols come from
 * /patientseeing (live). The demo clinic exposes clearly marked synthetic files and gives access
 * to the separate lab assistant from the lab tab.
 */
export default function Records() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("visits");
  const { clinic, branch, accent } = useActiveClinic("records");
  const query = useVisits(clinic?.id ?? null);
  const files = useFiles(clinic?.id ?? null);
  const inBranch = <T extends { place: { branchId: number } }>(list: T[] | undefined) =>
    (list ?? []).filter((x) => !branch || x.place.branchId === branch.id);
  const visits = (query.data?.visits ?? []).filter(
    (v) => !branch || v.place.branchId === branch.id,
  );

  return (
    <Screen
      header={<ClinicRibbon purpose="records" />}
      refreshing={query.isRefetching || files.isRefetching}
      onRefresh={() => {
        void query.refetch();
        void files.refetch();
      }}
    >
      <AppText variant="title2" accessibilityRole="header">
        {tr("Медкарта")}
      </AppText>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: "visits", label: tr("Приёмы") },
          { value: "labs", label: tr("Анализы") },
          { value: "docs", label: tr("Документы") },
          { value: "media", label: tr("Снимки") },
        ]}
      />

      {tab === "visits" ? (
        <>
          {awaitingData(query) ? <LoadingState /> : null}
          {query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : null}
          {query.isSuccess && visits.length === 0 ? (
            <EmptyState
              title={tr("Приёмов с протоколами пока нет")}
              body={tr("После приёма здесь появится заключение врача из МИС клиники.")}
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
                accessibilityLabel={tr("Приём {{v0}}, {{name}}", {
                  v0: formatDay(v.day),
                  name: v.doctor.name,
                })}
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
        <>
          {tab === "labs" && clinic?.source === "mock" ? (
            <Button
              title={tr("Пояснить анализ")}
              hint={tr("Учебные бланки с вымышленными показателями")}
              onPress={() => router.push("/lab-assistant")}
            />
          ) : null}
          {awaitingData(files) ? <LoadingState /> : null}
          {files.error ? (
            isApiError(files.error) && files.error.code === "CAPABILITY_UNAVAILABLE" ? (
              <Notice
                icon="construct-outline"
                title={tr("Требует метода API MyDoc")}
                body={files.error.message}
              />
            ) : (
              <ErrorState error={files.error} onRetry={() => void files.refetch()} />
            )
          ) : null}
          {files.data ? (
            <>
              {(() => {
                const list =
                  tab === "labs"
                    ? inBranch(files.data.labResults)
                    : tab === "docs"
                      ? inBranch(files.data.documents)
                      : inBranch(files.data.media);
                return list.length ? (
                  <FileList files={list} />
                ) : (
                  <EmptyState
                    title={
                      tab === "labs"
                        ? tr("Результатов анализов нет")
                        : tab === "docs"
                          ? tr("Документов нет")
                          : tr("Снимков и видео нет")
                    }
                    body={tr("Файлы появятся здесь после загрузки в МИС клиники.")}
                  />
                );
              })()}
              {files.data.mode === "demo" ? (
                <Notice
                  title={tr("Демо-данные")}
                  body={tr(
                    "В API MyDoc пока нет методов документов, анализов и снимков. Файлы — демо-заглушки, интерфейс готов к подключению.",
                  )}
                />
              ) : null}
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: space.md } });
