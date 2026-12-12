import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { visitForAppointment, type Appointment } from "@mydoc/shared";
import { useFiles, useVisits } from "@/api/patient";
import { tr } from "@/i18n/tr";
import { isApiError } from "@/lib/api";
import { awaitingData } from "@/lib/queryState";
import { space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { FileList } from "./FileList";
import { ListGroup, ListRow } from "./ListRow";
import { ErrorState, LoadingState } from "./States";

/**
 * «Результаты приёма» on a past appointment (ТЗ 4.4): the doctor's protocol and the documents of
 * this very visit, without hunting for them in «Медкарта». The protocol comes from MyDoc
 * `/patientseeing` when the source confirms an exact journal link. Other protocols remain
 * discoverable from the medical record.
 */
export function VisitResults({ appointment }: { appointment: Appointment }) {
  const router = useRouter();
  const clinicId = appointment.place.clinicId;
  const visits = useVisits(clinicId);
  const files = useFiles(clinicId);

  if (awaitingData(visits)) return <LoadingState label={tr("Ищем протокол и документы…")} />;
  if (visits.error) {
    return <ErrorState error={visits.error} onRetry={() => void visits.refetch()} />;
  }

  const visit = visits.data ? visitForAppointment(appointment, visits.data.visits) : null;
  const ofThisVisit = files.data
    ? [...files.data.documents, ...files.data.labResults, ...files.data.media].filter(
        (f) =>
          f.appointmentId === appointment.id &&
          f.place.clinicId === clinicId &&
          f.place.branchId === appointment.place.branchId &&
          f.place.source === appointment.place.source,
      )
    : [];
  // A clinic without the documents method (live MyDoc) simply has no documents here.
  const filesUnavailable = isApiError(files.error) && files.error.code === "CAPABILITY_UNAVAILABLE";

  return (
    <View style={styles.wrap}>
      <AppText variant="title3">
        {visit ? tr("Заключение опубликовано") : tr("Результаты приёма")}
      </AppText>
      {visit ? (
        <ListGroup>
          <ListRow
            title={tr("Протокол приёма")}
            detail={visit.sections.length ? visit.sections.join(" · ") : visit.doctor.name}
            tone="primary"
            onPress={() =>
              router.push({
                pathname: "/visit/[clinicId]/[id]",
                params: { clinicId, id: String(visit.id) },
              })
            }
          />
        </ListGroup>
      ) : (
        <>
          <AppText variant="body" tone="muted">
            {tr("Подтверждённой связи с этим приёмом нет. Заключение может быть в медкарте.")}
          </AppText>
          <Button
            title={tr("Открыть медкарту")}
            variant="quiet"
            onPress={() => router.push("/records")}
          />
          <Button
            title={tr("Обновить результаты")}
            variant="quiet"
            loading={visits.isRefetching}
            onPress={() => void visits.refetch()}
          />
        </>
      )}
      {ofThisVisit.length ? <FileList files={ofThisVisit} showDate={false} /> : null}
      {files.error && !filesUnavailable ? (
        <ErrorState error={files.error} onRetry={() => void files.refetch()} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: space.sm } });
