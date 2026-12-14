import type { Translations } from "./ru";

/**
 * Kazakh — the second interface language (team decision, docs/questions.md §3). Same keys as
 * ru.ts; the type makes a missing key a type error. Texts written right in the code are
 * translated in kkDict.ts. TODO(verify): read-through by a native speaker before the pilot.
 */
export const kk: Translations = {
  common: {
    retry: "Қайталау",
    cancel: "Бас тарту",
    close: "Жабу",
    continue: "Жалғастыру",
    signOut: "Шығу",
    demoClinic: "Демо-клиника",
    soon: "Келесі жинақта пайда болады",
    offline:
      "Интернет жоқ. Соңғы жүктелген деректер көрсетілген — байланыс пайда болғанда жаңартамыз.",
    loading: "Жүктеудеміз…",
  },
  welcome: {
    catalog: "Дәрігер мен уақытты табу",
    title: "MyDoc",
    subtitle: "MyDoc-қа қосылған барлық клиникаларда дәрігерге жазылу, қабылдаулар және нәтижелер.",
    patient: "Пациент ретінде кіру",
    doctor: "Дәрігер ретінде кіру",
    firstVisit: "Аккаунтсыз жазылу",
    firstVisitHint: "Клиникаға алғашқы жазылу — аты-жөні, ЖСН және WhatsApp нөмірі бойынша",
  },
  login: {
    phone: "Телефон нөмірі",
    phoneHint: "Клиникада көрсетілген және WhatsApp-қа қосылған нөмір",
    password: "Құпиясөз",
    showPassword: "Құпиясөзді көрсету",
    hidePassword: "Құпиясөзді жасыру",
    submit: "Кіру",
    patientTitle: "Пациенттің кіруі",
    patientPasswordHint: "Құпиясөз клиникаға алғашқы жазылудан кейін WhatsApp-қа келеді.",
    patientPasswordHintClinic: "Құпиясөзді клиниканың тіркеу бөлімі береді.",
    doctorTitle: "Дәрігердің кіруі",
    doctorPasswordHint: "Құпиясөзді клиниканың бас басқарушысы береді.",
    tabPassword: "Құпиясөз",
    tabOtp: "WhatsApp-тағы код",
    getCode: "Код алу",
    code: "WhatsApp-тағы код",
    codeSent: "Код {{phone}} нөміріне WhatsApp арқылы жіберілді.",
    resendIn: "Кодты {{seconds}} с кейін қайта жіберу",
    resend: "Кодты қайта жіберу",
    changePhone: "Нөмірді өзгерту",
    demoAccounts: "Тест аккаунттары",
    demoAccountsHint: "Демо-режим. Телефон мен құпиясөзді қою үшін басыңыз.",
    invalidPhone: "Нөмірді толық енгізіңіз: +7 және 10 сан",
  },
  consent: {
    title: "Дербес деректерді өңдеуге келісім",
    body:
      "MyDoc картаңыз бар клиникалардағы жазылуларыңызды, қабылдауларыңызды және құжаттарыңызды көрсетеді. " +
      "Медициналық деректер клиниканың МАЖ-ында қалады және қосымшада сақталмайды. " +
      "Қосымша сервері тек телефон нөмірі мен кіру деректерін сақтайды.\n\n" +
      "«Қабылдаймын» батырмасын басу арқылы сіз Қазақстан Республикасының «Дербес деректер және " +
      "оларды қорғау туралы» Заңына сәйкес дербес деректерді өңдеуге келісесіз. Келісімді клиникада қайтарып алуға болады.",
    accept: "Қабылдаймын",
  },
  role: {
    title: "Қалай жалғастырамыз?",
    subtitle:
      "Сізде пациент ретінде де, дәрігер ретінде де қолжетімділік бар. Рөлді профильде ауыстыруға болады.",
    patient: "Пациент ретінде",
    patientHint: "Менің жазылуларым, медкарта, төлемдер",
    doctor: "Дәрігер ретінде",
    doctorHint: "Кесте, қабылдаулар, хаттамалар",
    switch: "Рөлді ауыстыру",
  },
  clinic: {
    choose: "Клиниканы таңдаңыз",
    change: "Ауыстыру",
    branch: "«{{name}}» филиалы",
    allBranches: "Барлық филиалдар",
    none: "Картаңыз бар қосылған клиникалар жоқ",
    noneHint: "Клиникаға жазылыңыз — ол алғашқы жазылудан кейін осында пайда болады.",
  },
  patient: {
    tabs: {
      home: "Басты бет",
      book: "Жазылу",
      appointments: "Жазылулар",
      records: "Медкарта",
      more: "Тағы",
    },
    myAppointments: "Менің жазылуларым",
    greeting: "Сәлеметсіз бе, {{name}}",
    nextVisit: "Жақын жазылу",
    noVisits: "Жақын жазылулар жоқ",
    book: "Дәрігерге жазылу",
  },
  doctor: {
    tabs: { schedule: "Кесте", inbox: "Кіріс хабарлар", profile: "Профиль" },
    today: "Бүгін",
    noClinics: "Бірде-бір клиникаға қолжетімділік жоқ",
  },
  profile: {
    phone: "Телефон",
    clinics: "Клиникалар",
    payments: "Төлемдер мен чектер",
    bonuses: "Бонустар",
    waitlist: "Күту тізімі",
    notifications: "Хабарламалар",
  },
  session: {
    expiredTitle: "Сессия аяқталды",
    expiredBody: "Жалғастыру үшін қайта кіріңіз. Бұл деректеріңізді қорғайды.",
    signInAgain: "Қайта кіру",
  },
};
