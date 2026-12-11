import type { WaitlistPreferences } from "@mydoc/shared";
import { tr } from "@/i18n/tr";
import { calendar, formatDay } from "./format";

export function formatWaitlistConditions(
  from: string,
  to: string,
  preferences?: WaitlistPreferences,
): string {
  const { after, before, afterExclusive, beforeExclusive, excludedWeekdays } = preferences ?? {};
  const limits = [from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`];
  if (after && before && after === before) {
    limits.push(tr("Ровно в {{time}}", { time: after }));
  } else {
    if (after)
      limits.push(
        afterExclusive ? tr("После {{time}}", { time: after }) : tr("С {{time}}", { time: after }),
      );
    if (before)
      limits.push(
        beforeExclusive
          ? tr("До {{time}}", { time: before })
          : tr("До {{time}} включительно", { time: before }),
      );
  }
  if (excludedWeekdays?.length) {
    const days = excludedWeekdays.map((day) => calendar().weekdaysShort[day]).join(", ");
    limits.push(tr("Кроме: {{days}}", { days }));
  }
  return limits.join(" · ");
}
