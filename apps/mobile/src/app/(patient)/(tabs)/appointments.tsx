import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useAppointments } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { AppointmentCard } from "@/components/AppointmentCard";
import { Notice } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { Segmented } from "@/components/Segmented";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/**
 * All visits of the patient in every clinic at once (ТЗ 4.3, 4.4). Each card carries its clinic's
 * colour, so the mixed list still says where each visit is.
 */
export default function Appointments() {
  const router = useRouter();
  const [scope, setScope] = useState<"upcoming" | "past">("upcoming");
  const query = useAppointments(scope);
  const { accentOf } = useActiveClinic("records");
  const list = query.data?.appointments ?? [];

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <AppText variant="title2" accessibilityRole="header">
        {tr("Мои записи")}
      </AppText>
      <Segmented
        value={scope}
        onChange={setScope}
        options={[
          { value: "upcoming", label: tr("Предстоящие") },
          { value: "past", label: tr("Прошедшие") },
        ]}
      />

      {query.data?.unavailableClinics.length ? (
        <Notice
          tone="warning"
          icon="cloud-offline-outline"
          title={tr("Список может быть неполным")}
          body={tr("Не ответила: {{v0}}. Потяните вниз, чтобы обновить.", {
            v0: query.data.unavailableClinics.map((c) => c.clinicName).join(", "),
          })}
        />
      ) : null}

      {awaitingData(query) ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}

      {query.isSuccess && list.length === 0 ? (
        scope === "upcoming" ? (
          <EmptyState
            title={tr("Предстоящих записей нет")}
            body={tr("Запишитесь к врачу — запись появится здесь и в МИС клиники.")}
            action={{ title: tr("Записаться к врачу"), onPress: () => router.push("/book") }}
          />
        ) : (
          <EmptyState title={tr("Прошедших записей нет")} />
        )
      ) : null}

      <View style={styles.list}>
        {list.map((a) => (
          <AppointmentCard
            key={`${a.place.clinicId}:${a.id}`}
            appointment={a}
            accent={accentOf(a.place.clinicId)}
            onPress={() =>
              router.push({
                pathname: "/appointment/[clinicId]/[id]",
                params: { clinicId: a.place.clinicId, id: String(a.id), scope },
              })
            }
          />
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: space.md } });
