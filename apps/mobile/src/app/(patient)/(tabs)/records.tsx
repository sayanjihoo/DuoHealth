import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useGlobalSearchParams, useRouter } from "expo-router";
import { useFiles, useVisits } from "@/api/patient";
import { FileList } from "@/components/FileList";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { ClinicRibbon } from "@/components/ClinicRibbon";
import { Notice } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { ticketColors, ticketType } from "@/components/VisitTicket";
import { Segmented } from "@/components/Segmented";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { formatDay } from "@/lib/format";
import { isApiError } from "@/lib/api";
import { useActiveClinic } from "@/state/useActiveClinic";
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
  const [selectedTab, setSelectedTab] = useState<Tab>("visits");
  const { section } = useGlobalSearchParams<{ section?: string }>();
  const tab = section === "docs" ? "docs" : selectedTab;
  const { clinic, branch } = useActiveClinic("records");
  const query = useVisits(clinic?.id ?? null);
  const files = useFiles(clinic?.id ?? null);
  const inBranch = <T extends { place: { branchId: number } }>(list: T[] | undefined) =>
    (list ?? []).filter((x) => !branch || x.place.branchId === branch.id);
  const visits = (query.data?.visits ?? []).filter(
    (v) => !branch || v.place.branchId === branch.id,
  );

  return (
    <Screen
      header={<ClinicRibbon purpose="records" topInset={false} compact />}
      backgroundColor={ticketColors.paper}
      refreshing={query.isRefetching || files.isRefetching}
      onRefresh={() => {
        void query.refetch();
        void files.refetch();
      }}
    >
      <Segmented
        value={tab}
        onChange={(next) => {
          setSelectedTab(next);
          if (section === "docs") router.setParams({ section: undefined });
        }}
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
              <Pressable
                key={v.id}
                accessibilityRole="button"
                style={({ pressed }) => [styles.stub, pressed && { opacity: 0.75 }]}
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
                <View style={styles.stubDate}>
                  <AppText variant="bodyStrong" style={ticketType.ink}>
                    {formatDay(v.day)}
                  </AppText>
                  <AppText variant="caption" style={ticketType.muted}>
                    {v.time}
                  </AppText>
                </View>
                <View style={styles.stubBody}>
                  <AppText variant="bodyStrong" style={ticketType.ink}>
                    {v.doctor.name}
                  </AppText>
                  <AppText variant="caption" style={ticketType.muted}>
                    {v.place.branchName}
                  </AppText>
                </View>
              </Pressable>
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

const styles = StyleSheet.create({
  list: { gap: 6 },
  stub: {
    flexDirection: "row",
    minHeight: 76,
    backgroundColor: ticketColors.surface,
    borderWidth: 1,
    borderColor: ticketColors.edge,
  },
  stubDate: {
    width: "29%",
    borderRightWidth: 1,
    borderStyle: "dashed",
    borderColor: ticketColors.edge,
    justifyContent: "center",
    padding: 10,
  },
  stubBody: { flex: 1, padding: 12, gap: 3, justifyContent: "center" },
});
