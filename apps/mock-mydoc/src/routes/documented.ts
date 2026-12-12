/** The 30 methods documented at https://api.my-doc.kz — same paths, params, fields and envelope. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  addDaysToMyDocDate,
  formatMyDocDateTime,
  hhmmToSeconds,
  isMyDocDate,
  myDocDateToUnix,
  myDocDobToIsoDate,
  normalizeMyDocDay,
  formatPhone,
  normalizePhone,
  todayInMyDoc,
} from "@mydoc/shared";
import type {
  BookingAvailabilityResult,
  BookingServicesResult,
  MyDocBookingStaff,
  MyDocPatient,
} from "@mydoc/mydoc-client";
import {
  BadQueryError,
  byFields,
  bySubstring,
  fail,
  num,
  ok,
  paginateCursor,
  paginateOffset,
  type RawQuery,
} from "../envelope";
import {
  appendLog,
  assertBookable,
  freeWindows,
  MESSAGES,
  MockBusinessError,
  parseIdList,
  serializeJournalRow,
  servicesForBooking,
  toSlotWindow,
} from "../journal";
import { nowUnix, type JournalRow, type Subscriber } from "../store";

type Body = Record<string, unknown>;
const BOOKING_HORIZON_DAYS = 30;

const q = (req: FastifyRequest) => req.query as RawQuery;
const sub = (req: FastifyRequest): Subscriber => req.subscriber!;
const str = (v: unknown): string | undefined =>
  v === undefined || v === null || v === "" ? undefined : String(v);
const int = (v: unknown): number | undefined => {
  const n = Number(v);
  return v === undefined || v === null || v === "" || !Number.isFinite(n) ? undefined : n;
};
const notFound = (reply: FastifyReply, message: string) => reply.code(404).send(fail(message));
const lut = (unix: number) => formatMyDocDateTime(new Date(unix * 1000));

/** Accepts unix seconds or "YYYY-MM-DD[ HH:MM:SS]" for ≥ filters; returns unix seconds. */
function toUnix(value: string | undefined): number | undefined {
  if (!value) return undefined;
  if (/^\d{9,11}$/.test(value)) return Number(value);
  try {
    const day = normalizeMyDocDay(value);
    const time = value.length > 10 ? value.slice(11, 19) : "00:00:00";
    return Math.floor(new Date(`${day}T${time}+05:00`).getTime() / 1000);
  } catch {
    return undefined;
  }
}

function requireFields(body: Body, fields: string[]): void {
  const missing = fields.filter((f) => str(body[f]) === undefined);
  if (missing.length)
    throw new MockBusinessError(`Не заполнены обязательные поля: ${missing.join(", ")}`);
}

/** Validates the cl_* block shared by POST /patients and scenario B of POST /appointments. */
function validateClient(
  body: Body,
): Omit<MyDocPatient, "id" | "branch_id" | "createdate" | "last_update_time"> {
  requireFields(body, ["cl_name", "cl_dob", "cl_sex", "cl_phone", "cl_resident"]);
  const name = String(body.cl_name).trim();
  if (name.length > 200) throw new MockBusinessError("cl_name: не более 200 символов");
  let dob: string;
  try {
    dob = myDocDobToIsoDate(String(body.cl_dob));
  } catch {
    throw new MockBusinessError("cl_dob: формат dd.mm.YYYY");
  }
  const sex = int(body.cl_sex);
  if (sex !== 0 && sex !== 1) throw new MockBusinessError("cl_sex: 0 или 1");
  const phone = String(body.cl_phone);
  if (!/^\d{11,15}$/.test(phone))
    throw new MockBusinessError("cl_phone: только цифры с префиксом страны");
  const resident = int(body.cl_resident);
  if (resident !== 0 && resident !== 1) throw new MockBusinessError("cl_resident: 0 или 1");
  const iin = str(body.cl_iin);
  const passport = str(body.cl_passport);
  if (resident === 1 && !/^\d{12}$/.test(iin ?? ""))
    throw new MockBusinessError("cl_iin: 12 цифр для резидента");
  if (resident === 0 && !passport)
    throw new MockBusinessError("cl_passport обязателен для нерезидента");
  return {
    fio: name,
    is_teen: 0,
    description: null,
    dob,
    sex,
    phone: formatPhone(phone),
    iin: iin ?? null,
    resident,
    passport: passport ?? null,
    address: str(body.rec_address) ?? null,
    flat_num: str(body.rec_client_flat) ?? null,
    pac_city: null,
    online_access: 1,
    send_notice: 1,
    reg_from: "mobile",
  };
}

function findOrCreatePatient(
  s: Subscriber,
  body: Body,
  branchId: number,
  update: boolean,
): { id: number; isNew: boolean } {
  const fields = validateClient(body);
  const existing = fields.iin ? s.patients.find((p) => p.iin === fields.iin) : undefined;
  const now = nowUnix();
  if (existing) {
    if (update) {
      // Only identity and contact fields from the booking form; never wipe data the clinic entered.
      Object.assign(existing, {
        fio: fields.fio,
        dob: fields.dob,
        sex: fields.sex,
        phone: fields.phone,
        ...(fields.address ? { address: fields.address } : {}),
        ...(fields.flat_num ? { flat_num: fields.flat_num } : {}),
        last_update_time: lut(now),
      });
    }
    return { id: existing.id, isNew: false };
  }
  const patient: MyDocPatient = {
    ...fields,
    id: s.nextId.patient++,
    branch_id: branchId,
    createdate: now,
    last_update_time: lut(now),
  };
  s.patients.push(patient);
  return { id: patient.id, isNew: true };
}

function branchOf(s: Subscriber, branchId: number | undefined) {
  const branch = s.branches.find((b) => b.id === branchId);
  if (!branch) throw new MockBusinessError(MESSAGES.branchNotFound);
  return branch;
}

function minDuration(
  s: Subscriber,
  branchId: number,
  masterId: number,
  serviceIds: number[],
): number {
  return servicesForBooking(s, branchId, masterId, serviceIds).reduce(
    (sum, x) => sum + x.duration,
    0,
  );
}

function fittingWindows(
  s: Subscriber,
  branchId: number,
  masterId: number,
  day: string,
  duration: number,
) {
  return freeWindows(s, branchId, masterId, day).filter((w) => w.to - w.from >= duration);
}

function performers(s: Subscriber, branchId: number, serviceIds: number[]): number[] {
  return [...s.staffServices.entries()]
    .filter(
      ([doctorId, services]) =>
        serviceIds.every((id) => services.some((x) => x.service_id === id)) &&
        s.worktime.some((w) => w.user_id === doctorId && w.branch_id === branchId),
    )
    .map(([doctorId]) => doctorId);
}

export function registerDocumentedRoutes(app: FastifyInstance): void {
  // 1–2. Branches
  app.get("/branches", async (req) =>
    paginateOffset(
      bySubstring(byFields(sub(req).branches, q(req), ["id", "bin"]), q(req), [
        "name",
        "short_name",
        "director",
      ]),
      q(req),
    ),
  );
  app.get("/branches/:id", async (req, reply) => {
    const branch = sub(req).branches.find(
      (b) => b.id === Number((req.params as { id: string }).id),
    );
    return branch ? ok(branch) : notFound(reply, MESSAGES.branchNotFound);
  });

  // 3–4. Patients
  app.get("/patients", async (req) => {
    const query = q(req);
    let items = byFields(sub(req).patients, query, ["id", "branch_id", "iin"]);
    items = bySubstring(items, query, ["fio"]);
    if (query.phone) {
      // The filter format is undocumented; the mock accepts any spelling of the number.
      const wanted = normalizePhone(query.phone);
      items = items.filter((p) => p.phone !== null && normalizePhone(p.phone) === wanted);
    }
    if (query.last_update_time)
      items = items.filter((p) => p.last_update_time >= query.last_update_time!);
    return paginateCursor(items, query);
  });
  app.post("/patients", async (req) => {
    const body = req.body as Body;
    requireFields(body, ["branch_id", "source", "country_id"]);
    const s = sub(req);
    branchOf(s, int(body.branch_id));
    return ok({ id: findOrCreatePatient(s, body, int(body.branch_id)!, false).id });
  });

  // 5–7. Reference data
  app.get("/patientsources", async (req) =>
    paginateOffset(
      bySubstring(byFields(sub(req).sources, q(req), ["id"]), q(req), ["name"]),
      q(req),
    ),
  );
  app.get("/services", async (req) =>
    paginateOffset(
      bySubstring(
        byFields(sub(req).services, q(req), ["id", "cat_id", "branch_id", "status"]),
        q(req),
        ["name"],
      ),
      q(req),
    ),
  );
  app.get("/servicecategories", async (req) =>
    paginateOffset(
      bySubstring(byFields(sub(req).categories, q(req), ["id", "branch_id"]), q(req), ["name"]),
      q(req),
    ),
  );

  // 8. Visits with protocol groups (read only). Live path is /patientseeing (the documented
  // /patient-seeing answers «Ресурс не найден»), so the mock serves only the live one.
  app.get("/patientseeing", async (req) => {
    const query = q(req);
    const subscriber = sub(req);
    let items = byFields(subscriber.seeing, query, [
      "id",
      "patient_id",
      "user_id",
      "branch_id",
      "status",
    ]);
    const created = toUnix(query.create_date);
    if (created !== undefined) items = items.filter((x) => x.create_date >= created);
    if (query.last_update_time)
      items = items.filter((x) => x.last_update_time >= query.last_update_time!);
    const journal = new Map(subscriber.journal.map((row) => [row.id, row]));
    const savedLinks = new Map<number, number | null>();
    for (const protocol of subscriber.protocols.values()) {
      const previous = savedLinks.get(protocol.seeing_id);
      savedLinks.set(
        protocol.seeing_id,
        previous === undefined || previous === protocol.journal_id ? protocol.journal_id : null,
      );
    }

    return paginateCursor(
      items.map(({ journal_id, ...seeing }) => {
        // Legacy saved protocols carry their exact link in the saved journal map. Old seeded
        // protocols may lack a relation and remain available as standalone records.
        const id = journal_id ?? savedLinks.get(seeing.id);
        const row = id ? journal.get(id) : undefined;
        if (
          !row ||
          row.rec_status !== 1 ||
          row.patient_id !== seeing.patient_id ||
          row.master_id !== seeing.user_id ||
          row.branch_id !== seeing.branch_id
        )
          return seeing;
        return { ...seeing, journal_id: row.id };
      }),
      query,
    );
  });

  // 9. Journal (appointments)
  app.get("/journal", async (req) => {
    const query = q(req);
    let rows = byFields(sub(req).journal, query, [
      "id",
      "patient_id",
      "branch_id",
      "master_id",
      "status",
      "rec_status",
      "reg_from",
    ]);
    if (query.day) {
      const day = normalizeMyDocDay(query.day);
      rows = rows.filter((r) => r.day === day);
    }
    if (query.last_update_time)
      rows = rows.filter((r) => lut(r.last_update) >= query.last_update_time!);
    const dateadd = toUnix(query.dateadd);
    if (dateadd !== undefined) rows = rows.filter((r) => r.dateadd >= dateadd);
    const page = paginateCursor(rows, query);
    return { ...page, Data: (page.Data as JournalRow[]).map(serializeJournalRow) };
  });

  // 10. Change feed
  app.get("/journaldatalog", async (req) => {
    const query = q(req);
    let items = byFields(sub(req).dataLog, query, [
      "id",
      "branch_id",
      "jr_id",
      "author_id",
      "operation_type",
    ]);
    const idFrom = num(query.id_from);
    if (idFrom !== undefined) items = items.filter((x) => x.id >= idFrom);
    const from = toUnix(query.operation_date_from);
    const to = toUnix(query.operation_date_to);
    if (from !== undefined) items = items.filter((x) => x.operation_date >= from);
    if (to !== undefined) items = items.filter((x) => x.operation_date <= to);
    if (query.operation_date) {
      const day = normalizeMyDocDay(query.operation_date);
      items = items.filter((x) => normalizeMyDocDay(x.operation_date) === day);
    }
    return paginateCursor(items, query);
  });

  // 11–13. Payments (cash desk)
  app.get("/journalpayments", async (req) => {
    const query = q(req);
    let items = byFields(sub(req).payments, query, [
      "id",
      "branch_id",
      "parent_id",
      "operation_type",
      "record_id",
      "stock_movement_id",
      "is_product",
      "shift_id",
      "cash_id",
      "master_id",
      "client_id",
      "user_id",
      "cbitem_type",
      "status",
      "check_id",
    ]);
    items = bySubstring(items, query, ["comment"]);
    if (query.date)
      items = items.filter((p) => normalizeMyDocDay(p.date) === normalizeMyDocDay(query.date!));
    if (query.date_from)
      items = items.filter((p) => normalizeMyDocDay(p.date) >= normalizeMyDocDay(query.date_from!));
    if (query.date_to)
      items = items.filter((p) => normalizeMyDocDay(p.date) <= normalizeMyDocDay(query.date_to!));
    if (query.last_update_time)
      items = items.filter((p) => p.last_update_time >= query.last_update_time!);
    return paginateCursor(items, query);
  });
  app.post("/payments", async (req) => {
    const body = req.body as Body;
    requireFields(body, [
      "number",
      "branch_id",
      "cl_id",
      "record_id",
      "cash_id",
      "master_id",
      "money",
      "reservdate",
    ]);
    const s = sub(req);
    const number = String(body.number);
    if (number.length > 150) throw new MockBusinessError("number: не более 150 символов");
    const existing = s.paymentNumbers.get(number);
    if (existing) return ok({ payment_ids: existing });
    const money = Number(body.money);
    if (!(money > 0)) throw new MockBusinessError("money должно быть больше 0");
    const row = s.journal.find((r) => r.id === int(body.record_id));
    if (!row) throw new MockBusinessError(MESSAGES.notFound);
    const now = nowUnix();
    const id = s.nextId.payment++;
    s.payments.push({
      id,
      parent_id: null,
      operation_type: "income",
      record_id: row.id,
      stock_movement_id: null,
      is_product: int(body.isProduct) === 1 ? 1 : 0,
      shift_id: null,
      cash_id: int(body.cash_id) ?? null,
      master_id: int(body.master_id) ?? null,
      client_id: int(body.cl_id) ?? null,
      user_id: null,
      cbitem_type: 1,
      money,
      comment: null,
      status: 1,
      date: normalizeMyDocDay(String(body.reservdate)),
      date_added: now,
      branch_id: row.branch_id,
      check_id: null,
      last_update_time: lut(now),
    });
    if (row.status === 1 || row.status === 4) {
      row.status = 5;
      row.last_update = now;
      appendLog(s, row, 15, now);
    }
    s.paymentNumbers.set(number, [id]);
    return ok({ payment_ids: [id] });
  });
  app.post("/payments/cancel", async (req) => {
    const body = req.body as Body;
    requireFields(body, ["payment_id"]);
    const payment = sub(req).payments.find((p) => p.id === int(body.payment_id));
    if (!payment) throw new MockBusinessError("Платёж не найден");
    payment.status = 0;
    payment.last_update_time = lut(nowUnix());
    return ok({ payment_id: payment.id, status: 0 });
  });

  // 14–16. Cash boxes
  app.get("/cashboxes", async (req) =>
    paginateOffset(
      bySubstring(byFields(sub(req).cashboxes, q(req), ["id", "branch_id", "cashtype"]), q(req), [
        "name",
      ]),
      q(req),
    ),
  );
  const cashboxItems = async (req: FastifyRequest) =>
    paginateOffset(
      bySubstring(byFields(sub(req).cashboxItems, q(req), ["id", "branch_id", "type"]), q(req), [
        "name",
      ]),
      q(req),
    );
  app.get("/cashboxitems", cashboxItems);
  app.get("/cashbox-items", cashboxItems);
  app.get("/cashshifts", async (req) =>
    paginateOffset(
      bySubstring(
        byFields(sub(req).cashShifts, q(req), [
          "id",
          "cash_id",
          "open_user_id",
          "closed_by",
          "status",
          "branch_id",
        ]),
        q(req),
        ["notes"],
      ),
      q(req),
    ),
  );

  // 17–20. Staff
  app.get("/worktime", async (req) => {
    const query = q(req);
    let items = byFields(sub(req).worktime, query, [
      "id",
      "branch_id",
      "user_id",
      "doc_id",
      "is_staff",
    ]);
    if (query.day) {
      const day = normalizeMyDocDay(query.day);
      items = items.filter((w) => normalizeMyDocDay(w.day) === day);
    }
    return paginateOffset(items, query);
  });
  app.get("/users", async (req, reply) => {
    const s = sub(req);
    const query = q(req);
    // As the live API: the branch filter is spelled `branche_id`, `branch_id` is refused.
    if (query.branch_id !== undefined) {
      return reply
        .code(400)
        .send(
          fail(
            "Неизвестные параметры запроса: 'branch_id'. Разрешённые: id, branche_id, username, fullname, page, limit.",
          ),
        );
    }
    let items = bySubstring(byFields(s.users, query, ["id"]), query, ["username", "fullname"]);
    const branchId = num(query.branche_id);
    if (branchId !== undefined) {
      items = items.filter(
        (u) =>
          s.userPositions.some((x) => x.user_id === u.id && x.branch_id === branchId) ||
          s.worktime.some((w) => w.user_id === u.id && w.branch_id === branchId),
      );
    }
    return paginateOffset(items, query);
  });
  app.get("/positions", async (req) =>
    paginateOffset(
      bySubstring(byFields(sub(req).positions, q(req), ["id", "branch_id"]), q(req), ["name"]),
      q(req),
    ),
  );
  app.get("/userpositions", async (req) =>
    paginateOffset(
      byFields(sub(req).userPositions, q(req), ["id", "user_id", "pos_id", "branch_id"]),
      q(req),
    ),
  );

  // 21–22.
  app.get("/paymentchecks", async (req) =>
    paginateOffset(
      byFields(sub(req).checks, q(req), [
        "id",
        "branch_id",
        "patient_id",
        "author_id",
        "parent_id",
        "number",
        "type",
        "mode",
        "status",
      ]),
      q(req),
      { maxLimit: 100, maxPage: 1000 },
    ),
  );
  app.get("/countries", async (req) =>
    paginateOffset(
      bySubstring(byFields(req.mockStore.countries, q(req), ["id", "code", "prefix"]), q(req), [
        "name",
      ]),
      q(req),
      { maxLimit: 100, maxPage: 1000 },
    ),
  );

  // 23–25. Online booking
  app.get("/bookingservices", async (req) => {
    const s = sub(req);
    const query = q(req);
    const branchId = num(query.branch_id);
    if (branchId === undefined) throw new MockBusinessError("Не указан branch_id");
    branchOf(s, branchId);
    const filterIds = parseIdList(query.service_ids);
    const staffId = num(query.staff_id);
    const today = todayInMyDoc();
    const services: BookingServicesResult["services"] = [];
    for (const service of s.services) {
      if (service.branch_id !== branchId || service.status !== 1 || !service.isonline) continue;
      if (filterIds.length && !filterIds.includes(service.id)) continue;
      const doctors = performers(s, branchId, [service.id]).filter(
        (d) => staffId === undefined || d === staffId,
      );
      if (!doctors.length) continue;
      let slots = 0;
      let firstDate: string | null = null;
      let maxWindow = 0;
      for (let i = 0; i < BOOKING_HORIZON_DAYS; i += 1) {
        const day = addDaysToMyDocDate(today, i);
        for (const doctor of doctors) {
          const windows = fittingWindows(s, branchId, doctor, day, service.duration);
          slots += windows.length;
          if (windows.length && !firstDate) firstDate = day;
          for (const w of windows) maxWindow = Math.max(maxWindow, w.to - w.from);
        }
      }
      if (!slots) continue;
      const prices = doctors.map(
        (d) =>
          s.staffServices.get(d)?.find((x) => x.service_id === service.id)?.cost ??
          Number(service.cost),
      );
      services.push({
        id: service.id,
        cat_id: service.cat_id,
        branch_id: service.branch_id,
        name: service.name,
        cost: Number(service.cost),
        minCost: Math.min(...prices),
        maxCost: Math.max(...prices),
        duration: service.duration,
        isonline: 1,
        status: 1,
        slots_count: slots,
        max_window: maxWindow,
        first_date: firstDate,
      });
    }
    const catIds = new Set(services.map((x) => x.cat_id));
    const categories = s.categories.filter((c) => catIds.has(c.id));
    return ok<BookingServicesResult>({ categories, services });
  });

  app.get("/bookingstaff", async (req) => {
    const s = sub(req);
    const query = q(req);
    const branchId = num(query.branch_id);
    const serviceIds = parseIdList(query.service_ids);
    if (branchId === undefined || !serviceIds.length)
      throw new MockBusinessError("Не указаны branch_id и service_ids");
    branchOf(s, branchId);
    const staff: MyDocBookingStaff[] = performers(s, branchId, serviceIds).map((id) => {
      const user = s.users.find((u) => u.id === id)!;
      const pos = s.userPositions.find((x) => x.user_id === id);
      const reviews = s.reviews.filter((r) => r.master_id === id && r.status === 1);
      const booked = servicesForBooking(s, branchId, id, serviceIds);
      return {
        id,
        fullname: user.fullname,
        position: s.positions.find((p) => p.id === pos?.pos_id)?.name ?? null,
        photo: s.photos.get(id) ?? null,
        reviews_count: reviews.length,
        rating: reviews.length
          ? Math.round((reviews.reduce((a, r) => a + r.stars, 0) / reviews.length) * 10) / 10
          : null,
        duration: booked.reduce((a, x) => a + x.duration, 0),
        cost: booked.reduce((a, x) => a + x.cost, 0),
        sort: 100,
      };
    });
    staff.sort((a, b) => a.sort - b.sort || a.fullname.localeCompare(b.fullname, "ru"));
    return ok(staff);
  });

  app.get("/bookingavailability", async (req) => {
    const s = sub(req);
    const query = q(req);
    const branchId = num(query.branch_id);
    const masterId = num(query.staff_id);
    const serviceIds = parseIdList(query.service_ids);
    if (branchId === undefined || masterId === undefined || !serviceIds.length) {
      throw new MockBusinessError("Не указаны branch_id, service_ids и staff_id");
    }
    branchOf(s, branchId);
    const duration = minDuration(s, branchId, masterId, serviceIds);
    const today = todayInMyDoc();
    const availableDates: string[] = [];
    for (let i = 0; i < BOOKING_HORIZON_DAYS; i += 1) {
      const day = addDaysToMyDocDate(today, i);
      if (fittingWindows(s, branchId, masterId, day, duration).length) availableDates.push(day);
    }
    let date = query.datetime ? normalizeMyDocDay(query.datetime) : (availableDates[0] ?? today);
    if (!isMyDocDate(date)) date = today;
    return ok<BookingAvailabilityResult>({
      date,
      date_ts: myDocDateToUnix(date),
      master_id: masterId,
      service_ids: serviceIds,
      min_duration: duration,
      slots: fittingWindows(s, branchId, masterId, date, duration).map(toSlotWindow),
      available_dates: availableDates,
    });
  });

  // 26–28. Appointments
  app.post("/appointments", async (req) => {
    const s = sub(req);
    const body = req.body as Body;
    requireFields(body, [
      "branch_id",
      "master_id",
      "service_ids",
      "day",
      "time_from",
      "country_id",
      "source",
    ]);
    const branchId = int(body.branch_id)!;
    const masterId = int(body.master_id)!;
    branchOf(s, branchId);
    if (!s.sources.some(({ id }) => id === int(body.source))) {
      throw new MockBusinessError("Источник записи недоступен для подписчика.");
    }
    const day = String(body.day);
    if (!isMyDocDate(day)) throw new MockBusinessError("day: формат YYYY-MM-DD");
    let from: number;
    try {
      from = hhmmToSeconds(String(body.time_from));
    } catch {
      throw new MockBusinessError("time_from: формат HH:MM");
    }
    if (req.headers["x-mock-fault"] === "lock")
      throw new MockBusinessError("Lock wait timeout exceeded");

    let patientId: number;
    let isNew = false;
    if (str(body.cl_id) !== undefined) {
      const patient = s.patients.find((p) => p.id === int(body.cl_id));
      if (!patient) throw new MockBusinessError(MESSAGES.clientNotFound);
      if (Number(patient.online_access) !== 1) throw new MockBusinessError(MESSAGES.noOnlineAccess);
      patientId = patient.id;
    } else {
      const found = findOrCreatePatient(s, body, branchId, int(body.cl_need_update) !== 0);
      patientId = found.id;
      isNew = found.isNew;
    }
    if (s.blacklist.has(patientId)) throw new MockBusinessError(MESSAGES.blacklisted);

    const services = servicesForBooking(s, branchId, masterId, parseIdList(body.service_ids));
    const duration = services.reduce((a, x) => a + x.duration, 0);
    assertBookable(s, branchId, masterId, day, from, duration);

    const now = nowUnix();
    const row: JournalRow = {
      id: s.nextId.journal++,
      patient_id: patientId,
      branch_id: branchId,
      master_id: masterId,
      day,
      from,
      to: from + duration,
      status: 1,
      rec_status: 1,
      services,
      comment: null,
      token: "",
      reg_from: "mobile",
      dateadd: now,
      last_update: now,
      calling_res: null,
      cancel_comment: null,
      cancelled_at: null,
    };
    row.token = `apt-${s.key}-${row.id}`;
    s.journal.push(row);
    appendLog(s, row, 14, now);
    return ok({
      id: row.id,
      token: row.token,
      day,
      time_from: serializeTime(from),
      time_to: serializeTime(row.to),
      master_id: masterId,
      patient_id: patientId,
      is_new_patient: isNew,
      total_cost: services.reduce((a, x) => a + x.cost, 0),
      duration,
    });
  });

  app.delete("/appointments/:id", async (req, reply) => {
    const s = sub(req);
    const query = q(req);
    const row = s.journal.find((r) => r.id === Number((req.params as { id: string }).id));
    if (!row || row.branch_id !== num(query.branch_id)) return notFound(reply, MESSAGES.notFound);
    if (row.rec_status === 1) {
      const now = nowUnix();
      row.rec_status = 0;
      row.calling_res = num(query.calling_res) ?? null;
      row.cancel_comment = query.comment ? query.comment.slice(0, 255) : null;
      row.cancelled_at = now;
      row.last_update = now;
      appendLog(s, row, 16, now);
    }
    return ok({
      id: row.id,
      status: 0,
      calling_res: row.calling_res === null ? null : String(row.calling_res),
      comment: row.cancel_comment,
      cancelled_at: lut(row.cancelled_at ?? nowUnix()),
    });
  });

  app.patch("/appointments/:id", async (req, reply) => {
    const s = sub(req);
    const body = (req.body ?? {}) as Body;
    const row = s.journal.find((r) => r.id === Number((req.params as { id: string }).id));
    if (!row) return notFound(reply, MESSAGES.notFound);
    if (row.rec_status !== 1) throw new MockBusinessError(MESSAGES.cancelled);
    if (req.headers["x-mock-fault"] === "lock")
      throw new MockBusinessError("Lock wait timeout exceeded");
    const old = { day: row.day, time_from: serializeTime(row.from), master_id: row.master_id };
    const day = str(body.day) ?? row.day;
    if (!isMyDocDate(day)) throw new MockBusinessError("day: формат YYYY-MM-DD");
    const masterId = int(body.master_id) ?? row.master_id;
    const from = str(body.time_from) ? hhmmToSeconds(String(body.time_from)) : row.from;
    const serviceIds = str(body.service_ids)
      ? parseIdList(body.service_ids)
      : row.services.map((x) => x.service_id);
    const services = servicesForBooking(s, row.branch_id, masterId, serviceIds);
    const duration = services.reduce((a, x) => a + x.duration, 0);
    assertBookable(s, row.branch_id, masterId, day, from, duration, row.id);
    const now = nowUnix();
    Object.assign(row, {
      day,
      from,
      to: from + duration,
      master_id: masterId,
      services,
      last_update: now,
    });
    appendLog(s, row, 15, now);
    return ok({
      id: row.id,
      day,
      time_from: serializeTime(from),
      time_to: serializeTime(row.to),
      master_id: masterId,
      patient_id: row.patient_id,
      duration,
      total_cost: services.reduce((a, x) => a + x.cost, 0),
      updated_at: lut(now),
      old,
    });
  });

  // 29–30. Reviews (read only)
  app.get("/reviews", async (req) => {
    const query = q(req);
    let items = byFields(sub(req).reviews, query, [
      "id",
      "master_id",
      "client_id",
      "branch_id",
      "stars",
      "status",
      "day_added",
    ]);
    items = bySubstring(items, query, ["client_name", "review"]);
    const from = toUnix(query.date_added_from);
    const to = toUnix(query.date_added_to);
    if (from !== undefined)
      items = items.filter((r) => (toUnix(String(r.date_added)) ?? 0) >= from);
    if (to !== undefined) items = items.filter((r) => (toUnix(String(r.date_added)) ?? 0) <= to);
    return paginateOffset(items, query, { maxLimit: 100, maxPage: 1000 });
  });
  app.get("/reviews/:id", async (req, reply) => {
    const review = sub(req).reviews.find((r) => r.id === Number((req.params as { id: string }).id));
    return review ? ok(review) : notFound(reply, "Отзыв не найден");
  });
}

function serializeTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export { BadQueryError };
