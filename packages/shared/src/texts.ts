/**
 * Texts the gateway stores and the app shows: inbox lines and labels of the notification
 * settings. They are written in Russian here, once, and the app shows them through `tr()`, so
 * the Kazakh interface gets them too — `pnpm lint` (scripts/check-i18n.mjs) fails if a text of
 * this file has no Kazakh version in apps/mobile/src/i18n/kkDict.ts.
 *
 * Neutral on purpose (ТЗ 10): no names, services, doctors or diagnoses — the visit itself opens
 * in the app after login.
 */

export const BOOKING_SOURCE_UNAVAILABLE =
  "Онлайн-запись в этой клинике временно недоступна. Обратитесь в регистратуру.";

export const INBOX_TEXTS = {
  patient: {
    "appointment.created": { title: "Запись создана", body: "Запись сохранена в МИС клиники." },
    "appointment.updated": {
      title: "Запись изменена",
      body: "Время или детали записи изменились.",
    },
    "appointment.cancelled": {
      title: "Запись отменена",
      body: "Если это ошибка — запишитесь снова или позвоните в клинику.",
    },
    "waitlist.offer": {
      title: "Появилось более раннее время",
      body: "Время не забронировано: кто первым запишется, тот его и получит.",
    },
    "visit.results": {
      title: "Готовы результаты приёма",
      body: "Врач завершил протокол или выдал документ. Нажмите, чтобы посмотреть.",
    },
  },
  doctor: {
    "appointment.created": { title: "Новая запись", body: "В вашем расписании новая запись." },
    "appointment.updated": {
      title: "Запись изменена",
      body: "Запись в вашем расписании изменилась.",
    },
    "appointment.cancelled": {
      title: "Запись отменена",
      body: "Время в вашем расписании освободилось.",
    },
  },
} as const;

/** Labels of the notification settings screen, by role and event. */
export const NOTIFICATION_LABELS = {
  patient: {
    "waitlist.offer": "Появилось более раннее время (лист ожидания)",
    "visit.results": "Готовы результаты приёма",
    "appointment.created": "Новая запись",
    "appointment.updated": "Перенос записи",
    "appointment.cancelled": "Отмена записи",
  },
  doctor: {
    "appointment.created": "Новая запись в расписании",
    "appointment.updated": "Запись в расписании изменилась",
    "appointment.cancelled": "Запись в расписании отменена",
  },
} as const;
