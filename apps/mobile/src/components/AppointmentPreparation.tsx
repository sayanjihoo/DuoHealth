import { myDocDayTimeToDate, type Appointment } from "@mydoc/shared";
import { N_, tr } from "@/i18n/tr";
import { formatDayLong } from "@/lib/format";
import { AppText } from "./AppText";
import { Card, StatusChip } from "./Pieces";

const DEMO_GUIDES: Record<string, string> = {
  "alpha:1203": N_(
    "Проверьте адрес филиала заранее. Сохраните список тем и вопросов, которые хотите обсудить с врачом.",
  ),
};

export function AppointmentPreparation({ appointment }: { appointment: Appointment }) {
  const { place, status, day, timeFrom, services } = appointment;
  if (place.source !== "mock" || (status !== "confirmed" && status !== "prepaid")) return null;
  if (myDocDayTimeToDate(day, timeFrom).getTime() <= Date.now()) return null;
  const guides = services.flatMap(({ id, name }) => {
    const material = DEMO_GUIDES[`${place.clinicId}:${id}`];
    return material ? [{ id, name, material }] : [];
  });
  if (!guides.length) return null;

  return (
    <Card>
      <StatusChip label={tr("Памятка демо-клиники")} tone="info" />
      <AppText variant="title3" accessibilityRole="header">
        {tr("Как подготовиться")}
      </AppText>
      <AppText variant="caption" tone="muted">
        {formatDayLong(day)} · {timeFrom} · {place.branchName}
      </AppText>
      {guides.map(({ id, name, material }) => (
        <AppText key={id} variant="body">
          {services.length > 1 ? `${name}. ` : ""}
          {tr(material)}
        </AppText>
      ))}
    </Card>
  );
}
