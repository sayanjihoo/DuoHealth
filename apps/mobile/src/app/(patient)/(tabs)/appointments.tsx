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
        Мои записи
      </AppText>
      <Segmented
        value={scope}
        onChange={setScope}
        options={[
          { value: "upcoming", label: "Предстоящие" },
          { value: "past", label: "Прошедшие" },
        ]}
      />

      {query.data?.unavailableClinics.length ? (
        <Notice
          tone="warning"
          icon="cloud-offline-outline"
          title="Список может быть неполным"
          body={`Не ответила: ${query.data.unavailableClinics.map((c) => c.clinicName).join(", ")}. Потяните вниз, чтобы обновить.`}
        />
      ) : null}

      {query.isLoading ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}

      {query.isSuccess && list.length === 0 ? (
        scope === "upcoming" ? (
          <EmptyState
            title="Предстоящих записей нет"
            body="Запишитесь к врачу — запись появится здесь и в МИС клиники."
            action={{ title: "Записаться к врачу", onPress: () => router.push("/book") }}
          />
        ) : (
          <EmptyState title="Прошедших записей нет" />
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
