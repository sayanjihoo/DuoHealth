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

export function appointmentGuides(appointment: Appointment, followUp = false, now = Date.now()) {
  const { place, status, day, timeFrom, services } = appointment;
  if (place.source !== "mock") return [];
  if (!followUp && status !== "confirmed" && status !== "prepaid") return [];
  if (!followUp && myDocDayTimeToDate(day, timeFrom).getTime() <= now) return [];
  return services.flatMap(({ id, name }) => {
    const material = DEMO_GUIDES[`${place.clinicId}:${id}`];
    return material ? [{ id, name, material }] : [];
  });
}

export function AppointmentPreparation({
  appointment,
  followUp = false,
}: {
  appointment: Appointment;
  followUp?: boolean;
}) {
  const { place, day, timeFrom, services } = appointment;
  const guides = appointmentGuides(appointment, followUp);
  if (!guides.length) return null;

  return (
    <Card>
      <StatusChip label={tr("Памятка демо-клиники")} tone="info" />
      <AppText variant="title3" accessibilityRole="header">
        {followUp ? tr("Как подготовиться к повторному приёму") : tr("Как подготовиться")}
      </AppText>
      {!followUp ? (
        <AppText variant="caption" tone="muted">
          {formatDayLong(day)} · {timeFrom} · {place.branchName}
        </AppText>
      ) : null}
      {guides.map(({ id, name, material }) => (
        <AppText key={id} variant="body">
          {services.length > 1 ? `${name}. ` : ""}
          {tr(material)}
        </AppText>
      ))}
    </Card>
  );
}
