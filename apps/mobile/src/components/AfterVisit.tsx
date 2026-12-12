import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { LabExampleIdSchema, type Appointment, type LabExampleId } from "@mydoc/shared";
import { useClinics } from "@/api/queries";
import { readVisitQuestions } from "@/lib/visitQuestions";
import { useSession } from "@/state/session";
import { tr } from "@/i18n/tr";
import { AppointmentPreparation } from "./AppointmentPreparation";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { Card } from "./Pieces";
import { VisitResults } from "./VisitResults";
import { EXAMPLES } from "./labContent";

export function AfterVisit({ appointment }: { appointment: Appointment }) {
  const router = useRouter();
  const owner = useSession((session) => session.me?.userId);
  const selectClinic = useSession((session) => session.setActiveClinic);
  const bookingClinics = useClinics("booking");
  const bookingClinic = bookingClinics.data?.clinics.find(
    (clinic) => clinic.id === appointment.place.clinicId,
  );
  const [saved, setSaved] = useState<
    { owner: string; visit: string; example: LabExampleId; questions: string[] }[]
  >([]);
  const teaching = appointment.place.source === "mock";
  const visit = `${appointment.place.clinicId}.${appointment.id}`;

  useFocusEffect(
    useCallback(() => {
      if (!owner || !teaching) return;
      let active = true;
      void Promise.all(
        LabExampleIdSchema.options.map(async (example) => ({
          owner,
          visit,
          example,
          questions: await readVisitQuestions(example, owner, visit).catch(() => []),
        })),
      ).then((groups) => {
        if (active) setSaved(groups.filter((group) => group.questions.length > 0));
      });
      return () => {
        active = false;
      };
    }, [owner, teaching, visit]),
  );

  return (
    <Card>
      <AppText variant="title2" accessibilityRole="header">
        {tr("Что дальше после приёма")}
      </AppText>
      <VisitResults appointment={appointment} />
      <AppointmentPreparation appointment={appointment} followUp />
      {teaching
        ? saved
            .filter((group) => group.owner === owner && group.visit === visit)
            .map((group) => (
              <Card key={group.example}>
                <AppText variant="bodyStrong">{tr("Сохранённые вопросы · учебный бланк")}</AppText>
                <AppText variant="caption" tone="muted">
                  {tr(EXAMPLES[group.example])}
                </AppText>
                {group.questions.map((question, index) => (
                  <AppText key={index} variant="body">
                    {index + 1}. {question}
                  </AppText>
                ))}
              </Card>
            ))
        : null}
      {teaching ? (
        <Button
          title={tr("Открыть учебные анализы")}
          variant="secondary"
          onPress={() => router.push({ pathname: "/lab-assistant", params: { visit } })}
        />
      ) : null}
      <Button
        title={tr("Записаться на повторный приём")}
        disabled={!bookingClinic}
        onPress={() => {
          if (!bookingClinic) return;
          const branch = bookingClinic.branches.find(
            (item) => item.id === appointment.place.branchId,
          );
          selectClinic("booking", bookingClinic.id, branch?.id ?? null);
          router.push("/book");
        }}
      />
      {bookingClinics.isSuccess && !bookingClinic ? (
        <AppText variant="caption" tone="muted">
          {tr("Повторную запись можно уточнить в регистратуре этой клиники.")}
        </AppText>
      ) : null}
    </Card>
  );
}
