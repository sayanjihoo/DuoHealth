/**
 * Synthetic seeds for two demo clinics. ALL data is fictional: IINs start with "0000"
 * (impossible birth dates), phones are +7 700 000 xx xx, texts are marked «демо».
 * Dates are generated relative to "today" so the demo always has history and free slots.
 */
import {
  addDaysToMyDocDate,
  formatMyDocDateTime,
  hhmmToSeconds,
  myDocDateToUnix,
  myDocDayTimeToDate,
  secondsToHHMM,
  todayInMyDoc,
} from "@mydoc/shared";
import type { MyDocCountry, MyDocPatient, MyDocService } from "@mydoc/mydoc-client";
import type { JournalRow, ProtocolTemplate, StaffService, Subscriber } from "./store";
import { appendLog, seeingForVisit } from "./journal";

export const DEMO_IIN = {
  serikova: "000000000101",
  petrov: "000000000202",
  nurlanov: "000000000303",
} as const;

export const COUNTRIES: MyDocCountry[] = [
  { id: 1, flag: "🇰🇿", name: "Казахстан", prefix: "7", code: "KZ", mask: "999 999 99 99" },
  { id: 2, flag: "🇷🇺", name: "Россия", prefix: "7", code: "RU", mask: "999 999 99 99" },
  { id: 3, flag: "🇰🇬", name: "Кыргызстан", prefix: "996", code: "KG", mask: "999 999 999" },
  { id: 4, flag: "🇺🇿", name: "Узбекистан", prefix: "998", code: "UZ", mask: "99 999 99 99" },
];

/** Deterministic PRNG so every restart produces the same demo world. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PersonDef {
  id: number;
  fio: string;
  dob: string;
  sex: 0 | 1;
  phone: string;
  iin: string;
  online: boolean;
  branch: number;
  city?: string;
}

interface DoctorDef {
  id: number;
  fullname: string;
  username: string;
  position: number;
  /** branch → [from, to] "HH:MM" every day */
  hours: Record<number, [string, string]>;
  services: StaffService[];
  photo?: string | null;
  isStaff?: boolean;
}

interface PlannedVisit {
  patient: number;
  doctor: number;
  branch: number;
  service: number;
  dayOffset: number;
  time: string;
  status: number;
  kind?: "consultation" | "ultrasound" | "lab";
}

interface ClinicDef {
  key: string;
  name: string;
  token: string;
  seed: number;
  branches: { id: number; name: string; short_name: string }[];
  director: string;
  bin: string;
  categories: { id: number; branch_id: number; name: string }[];
  services: Pick<
    MyDocService,
    "id" | "branch_id" | "cat_id" | "name" | "cost" | "duration" | "isonline"
  >[];
  positions: { id: number; name: string }[];
  doctors: DoctorDef[];
  admins: { id: number; fullname: string; username: string }[];
  people: PersonDef[];
  blacklist: number[];
  visits: PlannedVisit[];
  fillerPatients: number[];
}

const FILLER_NAMES = [
  ["Абенов Тимур Канатович", 1],
  ["Смирнова Ольга Игоревна", 0],
  ["Жаксылыков Нурлан Асетович", 1],
  ["Ли Виктория Андреевна", 0],
  ["Оспанова Айжан Муратовна", 0],
  ["Кузнецов Дмитрий Олегович", 1],
  ["Бекова Камила Ринатовна", 0],
  ["Тулегенов Аслан Ерикович", 1],
  ["Мухамедиева Дана Сериковна", 0],
  ["Ким Артём Вячеславович", 1],
] as const;

function fillerPeople(startId: number, branch: number, phoneBase: number): PersonDef[] {
  return FILLER_NAMES.map(([fio, sex], i) => ({
    id: startId + i,
    fio,
    sex,
    dob: `19${70 + i * 3}-0${(i % 9) + 1}-1${i % 9}`,
    phone: `7700000${phoneBase + i}`,
    iin: `0000000009${String(startId + i).slice(-2)}`,
    online: i !== 1,
    branch,
  }));
}

const DEMO_PERSON = {
  serikova: {
    fio: "Серикова Динара Ержановна",
    dob: "1992-04-15",
    sex: 0 as const,
    phone: "77000000001",
    iin: DEMO_IIN.serikova,
  },
  petrov: {
    fio: "Петров Алексей Викторович",
    dob: "1988-09-03",
    sex: 1 as const,
    phone: "77000000002",
    iin: DEMO_IIN.petrov,
  },
  nurlanov: {
    fio: "Нурланов Ерлан Маратович",
    dob: "1979-01-22",
    sex: 1 as const,
    phone: "77000000102",
    iin: DEMO_IIN.nurlanov,
  },
};

export const PROTOCOL_TEMPLATES: ProtocolTemplate[] = [
  {
    id: 1,
    name: "Консультативный приём",
    kind: "consultation",
    sections: [
      {
        id: "complaints",
        title: "Жалобы",
        fields: [
          { id: "complaints", label: "Жалобы со слов пациента", type: "textarea", required: true },
        ],
      },
      {
        id: "anamnesis",
        title: "Анамнез",
        fields: [
          { id: "anamnesis", label: "Анамнез заболевания", type: "textarea", required: false },
          {
            id: "allergy",
            label: "Аллергологический анамнез",
            type: "select",
            required: true,
            options: ["Не отягощён", "Отягощён", "Не уточнён"],
            default: "Не уточнён",
          },
        ],
      },
      {
        id: "exam",
        title: "Объективный осмотр",
        fields: [
          { id: "temperature", label: "Температура", type: "number", required: false, unit: "°C" },
          {
            id: "pressure",
            label: "Артериальное давление",
            type: "text",
            required: false,
            hint: "Например, 120/80",
          },
          { id: "exam_notes", label: "Данные осмотра", type: "textarea", required: false },
        ],
      },
      {
        id: "conclusion",
        title: "Заключение",
        fields: [{ id: "conclusion", label: "Заключение врача", type: "textarea", required: true }],
      },
      {
        id: "recommendations",
        title: "Рекомендации",
        fields: [
          {
            id: "recommendations",
            label: "Рекомендации и назначения",
            type: "textarea",
            required: false,
          },
          { id: "next_visit", label: "Повторный приём", type: "date", required: false },
          {
            id: "sick_leave",
            label: "Нужен лист нетрудоспособности",
            type: "checkbox",
            required: false,
            default: false,
          },
        ],
      },
    ],
  },
  {
    id: 2,
    name: "УЗИ органов брюшной полости",
    kind: "ultrasound",
    sections: [
      {
        id: "liver",
        title: "Печень",
        fields: [
          {
            id: "liver_size",
            label: "Размер правой доли",
            type: "number",
            required: true,
            unit: "мм",
          },
          {
            id: "liver_echo",
            label: "Эхогенность",
            type: "select",
            required: true,
            options: ["Обычная", "Повышена", "Снижена"],
          },
          { id: "liver_notes", label: "Описание", type: "textarea", required: false },
        ],
      },
      {
        id: "gallbladder",
        title: "Желчный пузырь",
        fields: [
          { id: "gb_notes", label: "Описание", type: "textarea", required: false },
          {
            id: "gb_findings",
            label: "Находки",
            type: "multiselect",
            required: false,
            options: ["Без особенностей", "Перегиб", "Взвесь", "Конкременты"],
          },
        ],
      },
      {
        id: "conclusion",
        title: "Заключение",
        fields: [{ id: "conclusion", label: "Заключение", type: "textarea", required: true }],
      },
    ],
  },
  {
    id: 3,
    name: "Справка",
    kind: "certificate",
    sections: [
      {
        id: "certificate",
        title: "Справка",
        fields: [
          {
            id: "purpose",
            label: "Назначение справки",
            type: "select",
            required: true,
            options: ["Для работы", "Для учёбы", "Для бассейна", "Для спортивной секции"],
          },
          { id: "issued_on", label: "Дата выдачи", type: "date", required: true },
          { id: "text", label: "Текст справки", type: "textarea", required: true },
        ],
      },
    ],
  },
];

function clinicDefs(tokens: { alpha: string; beta: string }): ClinicDef[] {
  const alphaFillers = fillerPeople(1510, 101, 9010);
  const betaFillers = fillerPeople(2510, 201, 9110);
  return [
    {
      key: "alpha",
      name: "Демо-клиника «Альфа»",
      token: tokens.alpha,
      seed: 101,
      director: "Демо Директор Альфа",
      bin: "000000000001",
      branches: [
        { id: 101, name: "Демо-клиника «Альфа», филиал «Центр»", short_name: "Центр" },
        { id: 102, name: "Демо-клиника «Альфа», филиал «Северный»", short_name: "Северный" },
      ],
      categories: [
        { id: 1301, branch_id: 101, name: "Консультации" },
        { id: 1302, branch_id: 101, name: "Диагностика" },
        { id: 1311, branch_id: 102, name: "Консультации" },
        { id: 1312, branch_id: 102, name: "Диагностика" },
      ],
      services: [
        {
          id: 1201,
          branch_id: 101,
          cat_id: 1301,
          name: "Консультация терапевта",
          cost: 8000,
          duration: 1200,
          isonline: 1,
        },
        {
          id: 1202,
          branch_id: 101,
          cat_id: 1302,
          name: "УЗИ органов брюшной полости",
          cost: 12000,
          duration: 1800,
          isonline: 1,
        },
        {
          id: 1203,
          branch_id: 101,
          cat_id: 1301,
          name: "Консультация кардиолога",
          cost: 12000,
          duration: 1800,
          isonline: 1,
        },
        {
          id: 1204,
          branch_id: 101,
          cat_id: 1302,
          name: "ЭКГ",
          cost: 5000,
          duration: 900,
          isonline: 1,
        },
        {
          id: 1205,
          branch_id: 101,
          cat_id: 1302,
          name: "Справка для бассейна",
          cost: 3000,
          duration: 600,
          isonline: 0,
        },
        {
          id: 1211,
          branch_id: 102,
          cat_id: 1311,
          name: "Консультация терапевта",
          cost: 7500,
          duration: 1200,
          isonline: 1,
        },
        {
          id: 1214,
          branch_id: 102,
          cat_id: 1312,
          name: "ЭКГ",
          cost: 4500,
          duration: 900,
          isonline: 1,
        },
      ],
      positions: [
        { id: 1401, name: "Терапевт" },
        { id: 1402, name: "Врач УЗИ" },
        { id: 1403, name: "Кардиолог" },
        { id: 1490, name: "Администратор" },
      ],
      doctors: [
        {
          id: 1101,
          fullname: "Ахметова Айгерим Болатовна",
          username: "akhmetova",
          position: 1401,
          hours: { 101: ["09:00", "17:00"], 102: ["17:30", "20:00"] },
          services: [
            { service_id: 1201 },
            { service_id: 1204 },
            { service_id: 1211 },
            { service_id: 1214 },
          ],
        },
        {
          id: 1102,
          fullname: "Иванов Сергей Петрович",
          username: "ivanov",
          position: 1402,
          hours: { 101: ["10:00", "18:00"] },
          services: [{ service_id: 1202 }],
        },
        {
          id: 1103,
          fullname: "Нурланов Ерлан Маратович",
          username: "nurlanov",
          position: 1403,
          hours: { 101: ["09:00", "14:00"] },
          services: [{ service_id: 1203, cost: 13000 }, { service_id: 1204 }],
        },
      ],
      admins: [{ id: 1190, fullname: "Регистратура Альфа", username: "alpha-reception" }],
      people: [
        { id: 1501, ...DEMO_PERSON.serikova, online: true, branch: 101 },
        { id: 1502, ...DEMO_PERSON.petrov, online: true, branch: 101 },
        { id: 1503, ...DEMO_PERSON.nurlanov, online: true, branch: 101 },
        ...alphaFillers,
      ],
      blacklist: [1512],
      visits: [
        {
          patient: 1501,
          doctor: 1101,
          branch: 101,
          service: 1201,
          dayOffset: -30,
          time: "10:00",
          status: 2,
        },
        {
          patient: 1501,
          doctor: 1102,
          branch: 101,
          service: 1202,
          dayOffset: -12,
          time: "11:00",
          status: 2,
          kind: "ultrasound",
        },
        {
          patient: 1501,
          doctor: 1103,
          branch: 101,
          service: 1203,
          dayOffset: 3,
          time: "10:00",
          status: 4,
        },
        {
          patient: 1502,
          doctor: 1101,
          branch: 101,
          service: 1201,
          dayOffset: -20,
          time: "12:00",
          status: 2,
        },
        {
          patient: 1502,
          doctor: 1101,
          branch: 101,
          service: 1201,
          dayOffset: 2,
          time: "11:00",
          status: 1,
        },
        {
          patient: 1503,
          doctor: 1102,
          branch: 101,
          service: 1202,
          dayOffset: -40,
          time: "15:00",
          status: 2,
          kind: "ultrasound",
        },
      ],
      fillerPatients: alphaFillers.map((p) => p.id),
    },
    {
      key: "beta",
      name: "Демо-клиника «Бета»",
      token: tokens.beta,
      seed: 202,
      director: "Демо Директор Бета",
      bin: "000000000002",
      branches: [{ id: 201, name: "Демо-клиника «Бета», филиал «Главный»", short_name: "Главный" }],
      categories: [
        { id: 2301, branch_id: 201, name: "Консультации" },
        { id: 2302, branch_id: 201, name: "Диагностика" },
        { id: 2303, branch_id: 201, name: "Анализы" },
      ],
      services: [
        {
          id: 2201,
          branch_id: 201,
          cat_id: 2301,
          name: "Консультация педиатра",
          cost: 9000,
          duration: 1500,
          isonline: 1,
        },
        {
          id: 2202,
          branch_id: 201,
          cat_id: 2301,
          name: "Консультация невролога",
          cost: 11000,
          duration: 1800,
          isonline: 1,
        },
        {
          id: 2203,
          branch_id: 201,
          cat_id: 2302,
          name: "УЗИ щитовидной железы",
          cost: 9500,
          duration: 1200,
          isonline: 1,
        },
        {
          id: 2204,
          branch_id: 201,
          cat_id: 2303,
          name: "Общий анализ крови",
          cost: 3500,
          duration: 600,
          isonline: 1,
        },
        {
          id: 2205,
          branch_id: 201,
          cat_id: 2301,
          name: "Консультация кардиолога",
          cost: 14000,
          duration: 1800,
          isonline: 1,
        },
      ],
      positions: [
        { id: 2401, name: "Педиатр" },
        { id: 2402, name: "Невролог" },
        { id: 2403, name: "Кардиолог" },
        { id: 2404, name: "Медицинская сестра" },
        { id: 2405, name: "Врач УЗИ" },
        { id: 2490, name: "Администратор" },
      ],
      doctors: [
        {
          id: 2101,
          fullname: "Ким Елена Сергеевна",
          username: "kim",
          position: 2401,
          hours: { 201: ["09:00", "16:00"] },
          services: [{ service_id: 2201 }],
        },
        {
          id: 2102,
          fullname: "Садыков Арман Нурланович",
          username: "sadykov",
          position: 2402,
          hours: { 201: ["10:00", "18:00"] },
          services: [{ service_id: 2202 }],
        },
        {
          id: 2103,
          fullname: "Нурланов Ерлан Маратович",
          username: "nurlanov",
          position: 2403,
          hours: { 201: ["15:00", "19:00"] },
          services: [{ service_id: 2205 }],
        },
        {
          id: 2104,
          fullname: "Абдрахманова Сауле Касымовна",
          username: "abdrakhmanova",
          position: 2404,
          hours: { 201: ["08:00", "12:00"] },
          services: [{ service_id: 2204 }],
          isStaff: true,
        },
        {
          id: 2105,
          fullname: "Жумабаева Мадина Ериковна",
          username: "zhumabaeva",
          position: 2405,
          hours: { 201: ["09:00", "15:00"] },
          services: [{ service_id: 2203 }],
        },
      ],
      admins: [{ id: 2190, fullname: "Регистратура Бета", username: "beta-reception" }],
      people: [{ id: 2501, ...DEMO_PERSON.serikova, online: true, branch: 201 }, ...betaFillers],
      blacklist: [],
      visits: [
        {
          patient: 2501,
          doctor: 2102,
          branch: 201,
          service: 2202,
          dayOffset: -25,
          time: "11:00",
          status: 2,
        },
        {
          patient: 2501,
          doctor: 2104,
          branch: 201,
          service: 2204,
          dayOffset: -25,
          time: "09:00",
          status: 2,
          kind: "lab",
        },
        {
          patient: 2501,
          doctor: 2103,
          branch: 201,
          service: 2205,
          dayOffset: 6,
          time: "16:00",
          status: 5,
        },
      ],
      fillerPatients: betaFillers.map((p) => p.id),
    },
  ];
}

function buildSubscriber(def: ClinicDef, today: string, publicBaseUrl: string): Subscriber {
  const rand = mulberry32(def.seed);
  const seedTime = myDocDateToUnix(addDaysToMyDocDate(today, -60)) + 9 * 3600;
  const lut = (unix: number) => formatMyDocDateTime(new Date(unix * 1000));

  const sub: Subscriber = {
    key: def.key,
    name: def.name,
    token: def.token,
    branches: def.branches.map((b) => ({ ...b, director: def.director, bin: def.bin })),
    patients: [],
    blacklist: new Set(def.blacklist),
    sources: [
      { id: 1, name: "Мобильное приложение MyDoc" },
      { id: 2, name: "Регистратура" },
      { id: 3, name: "Сайт клиники" },
    ],
    categories: def.categories,
    services: def.services.map((s) => ({
      ...s,
      is_set: 0,
      is_action: 0,
      solary_cost: null,
      onlinename: s.isonline ? s.name : null,
      description: "Демо-услуга",
      iflimittime: 0,
      period_from: null,
      period_to: null,
      daysaccess: null,
      time_aval_from: null,
      time_aval_to: null,
      show_onsite: 1,
      show_mydoc: s.isonline,
      use_in_analitycs: 1,
      agree_id: null,
      send_notice: 1,
      status: 1,
    })),
    users: [
      ...def.doctors.map((d) => ({ id: d.id, fullname: d.fullname, username: d.username })),
      ...def.admins,
    ],
    positions: def.positions.map((p) => ({
      ...p,
      description: null,
      branch_id: def.branches[0]!.id,
    })),
    userPositions: def.doctors.map((d, i) => ({
      id: def.seed * 10 + i,
      user_id: d.id,
      pos_id: d.position,
      branch_id: Number(Object.keys(d.hours)[0]),
    })),
    worktime: [],
    staffServices: new Map(def.doctors.map((d) => [d.id, d.services])),
    photos: new Map(def.doctors.map((d) => [d.id, d.photo ?? null])),
    journal: [],
    dataLog: [],
    seeing: [],
    payments: [],
    checks: [],
    cashboxes: def.branches.flatMap((b, i) => [
      {
        id: b.id * 10 + 1,
        branch_id: b.id,
        name: "Наличная касса",
        comment: null,
        cashtype: 0 as const,
      },
      {
        id: b.id * 10 + 2 + i * 0,
        branch_id: b.id,
        name: "Безналичная касса",
        comment: "Kaspi / карта",
        cashtype: 1 as const,
      },
    ]),
    cashboxItems: def.branches.flatMap((b) => [
      { id: b.id * 10 + 1, branch_id: b.id, name: "Оплата услуг", comment: null, type: 1 as const },
      { id: b.id * 10 + 2, branch_id: b.id, name: "Возврат", comment: null, type: 0 as const },
    ]),
    cashShifts: def.branches.map((b) => ({
      id: b.id * 10 + 1,
      cash_id: b.id * 10 + 2,
      open_user_id: def.admins[0]!.id,
      shift_start: `${today} 08:00:00`,
      shift_end: null,
      initial_amount: 0,
      final_amount: null,
      calculated_amount: null,
      difference: null,
      status: "open",
      notes: null,
      closed_by: null,
      created_at: `${today} 08:00:00`,
      branch_id: b.id,
    })),
    reviews: [],
    templates: PROTOCOL_TEMPLATES,
    protocols: new Map(),
    documents: new Map(),
    paymentNumbers: new Map(),
    nextId: {
      patient: def.seed * 100 + 1,
      journal: def.seed * 1000 + 1,
      log: def.seed * 1000 + 1,
      seeing: def.seed * 1000 + 1,
      payment: def.seed * 1000 + 1,
      check: def.seed * 1000 + 1,
      // Far from journal-derived ids (journal id × 10 + n) of the demo documents.
      document: 9_000_000 + def.seed * 1000 + 1,
    },
  };

  sub.patients = def.people.map((p): MyDocPatient => ({
    id: p.id,
    branch_id: p.branch,
    fio: p.fio,
    is_teen: 0,
    description: "Демо-карточка",
    dob: p.dob,
    sex: p.sex,
    phone: `+7 ${p.phone.slice(1, 4)} ${p.phone.slice(4, 7)} ${p.phone.slice(7, 9)} ${p.phone.slice(9)}`,
    iin: p.iin,
    resident: 1,
    passport: null,
    address: "г. Петропавловск (демо)",
    flat_num: null,
    createdate: seedTime,
    pac_city: "Петропавловск",
    online_access: p.online ? 1 : 0,
    send_notice: 1,
    reg_from: "desktop",
    last_update_time: lut(seedTime),
  }));

  // Work schedule from -45 to +30 days, with one extra demo window for the waitlist scenario.
  let wtId = def.seed * 10_000;
  for (let offset = -45; offset <= 30; offset += 1) {
    const day = addDaysToMyDocDate(today, offset);
    for (const doctor of def.doctors) {
      const hours = Object.entries(doctor.hours);
      if (doctor.id === 1103 && offset > 0) hours.push(["101", ["18:20", "18:50"]]);
      for (const [branch, [from, to]] of hours) {
        sub.worktime.push({
          id: (wtId += 1),
          branch_id: Number(branch),
          day: myDocDateToUnix(day),
          doc_id: doctor.id,
          time_from: from,
          time_to: to,
          user_id: doctor.id,
          date_added: seedTime,
          is_staff: doctor.isStaff ? 1 : 0,
        });
      }
    }
  }

  const serviceById = new Map(sub.services.map((s) => [s.id, s]));
  const priceFor = (doctorId: number, serviceId: number): number => {
    const personal = sub.staffServices.get(doctorId)?.find((s) => s.service_id === serviceId)?.cost;
    return personal ?? Number(serviceById.get(serviceId)?.cost ?? 0);
  };

  const addVisit = (v: PlannedVisit) => {
    const service = serviceById.get(v.service)!;
    const day = addDaysToMyDocDate(today, v.dayOffset);
    const from = hhmmToSeconds(v.time);
    const dateadd = Math.min(
      myDocDayTimeToDate(day, v.time).getTime() / 1000 - 3 * 86400,
      Math.floor(Date.now() / 1000) - 3600,
    );
    const row: JournalRow = {
      id: sub.nextId.journal++,
      patient_id: v.patient,
      branch_id: v.branch,
      master_id: v.doctor,
      day,
      from,
      to: from + service.duration,
      status: v.status,
      rec_status: 1,
      services: [
        { service_id: v.service, cost: priceFor(v.doctor, v.service), duration: service.duration },
      ],
      comment: null,
      token: `demo-${def.key}-${sub.nextId.journal}`,
      reg_from: "desktop",
      dateadd,
      last_update: dateadd,
      calling_res: null,
      cancel_comment: null,
      cancelled_at: null,
    };
    sub.journal.push(row);
    appendLog(sub, row, 14, row.dateadd, def.admins[0]!.id);
    const past = v.dayOffset < 0;
    if (past && v.status === 2) {
      sub.seeing.push(seeingForVisit(sub, row, v.kind ?? "consultation", lut(row.last_update)));
      addPayment(row, row.services[0]!.cost);
    }
    if (v.status === 5) addPayment(row, Math.round(row.services[0]!.cost / 2));
    return row;
  };

  const addPayment = (row: JournalRow, money: number) => {
    const at = myDocDayTimeToDate(row.day, secondsToHHMM(row.from)).getTime() / 1000;
    const checkId = sub.nextId.check++;
    const token = `chk-${def.key}-${checkId}`;
    sub.checks.push({
      id: checkId,
      parent_id: null,
      number: `ДЕМО-${checkId}`,
      patient_id: row.patient_id,
      author_id: def.admins[0]!.id,
      money,
      type: 1,
      mode: 1,
      token,
      time: Math.min(at, Math.floor(Date.now() / 1000)),
      url: `${publicBaseUrl}/demo-checks/${def.key}/${token}`,
      status: 1,
      branch_id: row.branch_id,
    });
    sub.payments.push({
      id: sub.nextId.payment++,
      parent_id: null,
      operation_type: "income",
      record_id: row.id,
      stock_movement_id: null,
      is_product: 0,
      shift_id: null,
      cash_id: row.branch_id * 10 + 2,
      master_id: row.master_id,
      client_id: row.patient_id,
      user_id: def.admins[0]!.id,
      cbitem_type: 1,
      money,
      comment: null,
      status: 1,
      date: row.day,
      date_added: Math.min(at, Math.floor(Date.now() / 1000)),
      branch_id: row.branch_id,
      check_id: checkId,
      last_update_time: lut(Math.min(at, Math.floor(Date.now() / 1000))),
    });
  };

  // Scripted history of the demo accounts first, so filler bookings never collide with it.
  for (const v of def.visits) addVisit(v);

  // Filler bookings: about a third of each doctor's day is booked by synthetic patients.
  const busy = (doctor: number, day: string, from: number, to: number) =>
    sub.journal.some(
      (r) =>
        r.master_id === doctor && r.day === day && r.rec_status === 1 && r.from < to && from < r.to,
    );
  for (let offset = -14; offset <= 14; offset += 1) {
    const day = addDaysToMyDocDate(today, offset);
    for (const doctor of def.doctors) {
      for (const [branch, [fromHHMM, toHHMM]] of Object.entries(doctor.hours)) {
        const serviceIds = doctor.services
          .map((s) => s.service_id)
          .filter((id) => serviceById.get(id)?.branch_id === Number(branch));
        if (serviceIds.length === 0) continue;
        for (let t = hhmmToSeconds(fromHHMM); t < hhmmToSeconds(toHHMM); t += 30 * 60) {
          if (rand() > 0.33) continue;
          const serviceId = serviceIds[Math.floor(rand() * serviceIds.length)]!;
          const duration = serviceById.get(serviceId)!.duration;
          if (t + duration > hhmmToSeconds(toHHMM) || busy(doctor.id, day, t, t + duration))
            continue;
          const patient = def.fillerPatients[Math.floor(rand() * def.fillerPatients.length)]!;
          const status = offset < 0 ? (rand() < 0.85 ? 2 : 3) : rand() < 0.5 ? 4 : 1;
          addVisit({
            patient,
            doctor: doctor.id,
            branch: Number(branch),
            service: serviceId,
            dayOffset: offset,
            time: secondsToHHMM(t),
            status,
            kind: serviceById.get(serviceId)!.name.startsWith("УЗИ")
              ? "ultrasound"
              : serviceById.get(serviceId)!.name.includes("анализ")
                ? "lab"
                : "consultation",
          });
        }
      }
    }
  }

  const reviewTexts = [
    "Внимательный врач, всё объяснил (демо-отзыв).",
    "Приняли вовремя, спасибо (демо-отзыв).",
    "Удобная запись через приложение (демо-отзыв).",
  ];
  let reviewId = def.seed * 100;
  for (const doctor of def.doctors) {
    for (let i = 0; i < 3; i += 1) {
      const patient = def.fillerPatients[(i + doctor.id) % def.fillerPatients.length]!;
      sub.reviews.push({
        id: (reviewId += 1),
        master_id: doctor.id,
        day_added: addDaysToMyDocDate(today, -10 * (i + 1)),
        date_added: lut(seedTime + i * 86400),
        client_id: patient,
        client_name: "Демо-пациент",
        review: reviewTexts[i]!,
        answer: i === 0 ? "Спасибо за отзыв!" : null,
        stars: 5 - (i === 2 ? 1 : 0),
        status: 1,
        branch_id: Number(Object.keys(doctor.hours)[0]),
      });
    }
  }

  return sub;
}

export interface SeedOptions {
  tokens: { alpha: string; beta: string };
  publicBaseUrl: string;
  today?: string;
}

export function seedSubscribers({
  tokens,
  publicBaseUrl,
  today = todayInMyDoc(),
}: SeedOptions): Subscriber[] {
  return clinicDefs(tokens).map((def) => buildSubscriber(def, today, publicBaseUrl));
}
