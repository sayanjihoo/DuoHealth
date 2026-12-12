import type { DemoPatientSeeing } from "./store";
/** Appointment logic of the mock: windows, booking, cancel, reschedule and the change feed. */
import {
  formatMyDocDateTime,
  hhmmToSeconds,
  myDocDateToUnix,
  myDocDayTimeToDate,
  secondsSinceMyDocMidnight,
  secondsToHHMM,
  todayInMyDoc,
} from "@mydoc/shared";
import type { MyDocJournalRecord, MyDocSlotWindow } from "@mydoc/mydoc-client";
import { nowUnix, type JournalRow, type Subscriber } from "./store";

/** Business error with the Russian text MyDoc would return (HTTP 200, IsSuccess:false). */
export class MockBusinessError extends Error {
  constructor(
    message: string,
    readonly httpStatus = 200,
  ) {
    super(message);
  }
}

export const MESSAGES = {
  slotTaken: "Выбранное время уже занято",
  noWindow: "Нет подходящего окна на выбранное время",
  serviceUnavailable: "Услуга недоступна у выбранного врача или в филиале",
  blacklisted: "Пациент находится в чёрном списке",
  noOnlineAccess: "У пациента нет доступа к онлайн-записи",
  clientNotFound: "Пациент cl_id не найден",
  cancelled: "Запись отменена, изменение невозможно",
  notFound: "Запись не найдена",
  branchNotFound: "Филиал не найден",
  pastTime: "Нельзя записаться на прошедшее время",
} as const;

export function appendLog(
  sub: Subscriber,
  row: JournalRow,
  operation: 14 | 15 | 16,
  at: number = nowUnix(),
  authorId: number | null = null,
): void {
  sub.dataLog.push({
    id: sub.nextId.log++,
    jr_id: row.id,
    author_id: authorId,
    operation_type: operation,
    operation_date: at,
    branch_id: row.branch_id,
    data: [
      {
        v1: row.patient_id,
        v2: myDocDateToUnix(row.day),
        v3: row.from,
        v4: row.to,
        v5: row.to - row.from,
        v6: row.comment,
        v7: null,
        v8: row.master_id,
        v9: row.status,
        v10: 0,
        v11: null,
        v12: row.reg_from === "mobile" ? 1 : 2,
      },
    ],
  });
}

/** Documented /journal shape. day/timefrom/timeto are unix seconds as in the documentation example. */
export function serializeJournalRow(row: JournalRow): MyDocJournalRecord {
  return {
    id: row.id,
    patient_id: row.patient_id,
    dateadd: row.dateadd,
    day: myDocDateToUnix(row.day),
    timefrom: Math.floor(myDocDayTimeToDate(row.day, secondsToHHMM(row.from)).getTime() / 1000),
    timeto: Math.floor(myDocDayTimeToDate(row.day, secondsToHHMM(row.to)).getTime() / 1000),
    send_notice: 1,
    comment: row.comment,
    master_id: row.master_id,
    status: row.status,
    rec_status: row.rec_status,
    token: row.token,
    branch_id: row.branch_id,
    // Reproduces the documentation example verbatim, including the trailing space in the key.
    "reg_from ": row.reg_from,
    last_update_time: formatMyDocDateTime(new Date(row.last_update * 1000)),
    details: row.services.map((s, i) => ({
      detail_id: row.id * 10 + i,
      service_id: s.service_id,
      cost: s.cost,
      serv_cost: s.cost,
      sal_value: Math.round(s.cost * 0.3),
      duration: s.duration,
      detail_status: 1,
    })),
  };
}

const SEEING_TEXT: Record<string, { group: string; text: string }[]> = {
  consultation: [
    { group: "Жалобы", text: "Демо-текст. Плановый осмотр, активных жалоб в демо-карточке нет." },
    { group: "Анамнез", text: "Демо-текст. Сведения анамнеза в демо-карточке не заполняются." },
    { group: "Заключение", text: "Демо-текст заключения. Не является медицинским документом." },
    { group: "Рекомендации", text: "Демо-текст: повторный приём по необходимости." },
  ],
  ultrasound: [
    {
      group: "Описание",
      text: "Демо-описание исследования. Значения в демо-данных не указываются.",
    },
    { group: "Заключение", text: "Демо-заключение УЗИ. Не является медицинским документом." },
  ],
  lab: [
    {
      group: "Результат",
      text: "Демо-результат анализа. Показатели в демо-карточке не заполнены.",
    },
  ],
};

export function seeingForVisit(
  sub: Subscriber,
  row: JournalRow,
  kind: "consultation" | "ultrasound" | "lab",
  lastUpdate: string,
): DemoPatientSeeing {
  const id = sub.nextId.seeing++;
  return {
    id,
    journal_id: row.id,
    patient_id: row.patient_id,
    user_id: row.master_id,
    create_date: Math.floor(myDocDayTimeToDate(row.day, secondsToHHMM(row.to)).getTime() / 1000),
    status: 1,
    token: `seeing-${sub.key}-${id}`,
    branch_id: row.branch_id,
    last_update_time: lastUpdate,
    details: (SEEING_TEXT[kind] ?? []).map((d, i) => ({
      detail_id: id * 10 + i,
      group_num: i + 1,
      group_name: d.group,
      data: d.text,
    })),
  };
}

const overlaps = (a: number, b: number, c: number, d: number) => a < d && c < b;

/** Free windows of a doctor in a branch on a day: work time minus active bookings minus the past. */
export function freeWindows(
  sub: Subscriber,
  branchId: number,
  masterId: number,
  day: string,
  excludeJournalId?: number,
): { from: number; to: number }[] {
  const dayUnix = myDocDateToUnix(day);
  let windows = sub.worktime
    .filter((w) => w.branch_id === branchId && w.user_id === masterId && w.day === dayUnix)
    .map((w) => ({
      from: hhmmToSeconds(String(w.time_from)),
      to: hhmmToSeconds(String(w.time_to)),
    }));

  const today = todayInMyDoc();
  if (day < today) return [];
  if (day === today) {
    const now = Math.ceil(secondsSinceMyDocMidnight() / 300) * 300;
    windows = windows.map((w) => ({ from: Math.max(w.from, now), to: w.to }));
  }

  const busy = sub.journal
    .filter(
      (r) =>
        r.master_id === masterId &&
        r.day === day &&
        r.rec_status === 1 &&
        r.id !== excludeJournalId,
    )
    .sort((a, b) => a.from - b.from);

  const result: { from: number; to: number }[] = [];
  for (const w of windows) {
    let cursor = w.from;
    for (const b of busy) {
      if (b.to <= cursor || b.from >= w.to) continue;
      if (b.from > cursor) result.push({ from: cursor, to: b.from });
      cursor = Math.max(cursor, b.to);
    }
    if (cursor < w.to) result.push({ from: cursor, to: w.to });
  }
  return result.filter((w) => w.to > w.from);
}

export function toSlotWindow(w: { from: number; to: number }): MyDocSlotWindow {
  return { from: w.from, to: w.to, from_time: secondsToHHMM(w.from), to_time: secondsToHHMM(w.to) };
}

export function servicesForBooking(
  sub: Subscriber,
  branchId: number,
  masterId: number,
  serviceIds: number[],
): { service_id: number; cost: number; duration: number }[] {
  const staff = sub.staffServices.get(masterId) ?? [];
  return serviceIds.map((id) => {
    const service = sub.services.find((s) => s.id === id);
    const performed = staff.find((s) => s.service_id === id);
    if (
      !service ||
      service.branch_id !== branchId ||
      service.status !== 1 ||
      !service.isonline ||
      !performed
    ) {
      throw new MockBusinessError(MESSAGES.serviceUnavailable);
    }
    return {
      service_id: id,
      cost: performed.cost ?? Number(service.cost),
      duration: service.duration,
    };
  });
}

/** Validates that [from, from+duration) fits a free window; distinguishes "taken" from "no window". */
export function assertBookable(
  sub: Subscriber,
  branchId: number,
  masterId: number,
  day: string,
  from: number,
  duration: number,
  excludeJournalId?: number,
): void {
  const today = todayInMyDoc();
  if (day < today || (day === today && from < secondsSinceMyDocMidnight())) {
    throw new MockBusinessError(MESSAGES.pastTime);
  }
  const to = from + duration;
  const fits = freeWindows(sub, branchId, masterId, day, excludeJournalId).some(
    (w) => w.from <= from && to <= w.to,
  );
  if (fits) return;
  const taken = sub.journal.some(
    (r) =>
      r.master_id === masterId &&
      r.day === day &&
      r.rec_status === 1 &&
      r.id !== excludeJournalId &&
      overlaps(r.from, r.to, from, to),
  );
  throw new MockBusinessError(taken ? MESSAGES.slotTaken : MESSAGES.noWindow);
}

export function parseIdList(csv: unknown): number[] {
  return String(csv ?? "")
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n > 0);
}
