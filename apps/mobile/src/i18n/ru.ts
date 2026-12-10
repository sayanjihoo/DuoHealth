/** Russian — the main interface language. Keys mirror screens. */
export const ru = {
  common: {
    retry: "Повторить",
    cancel: "Отмена",
    close: "Закрыть",
    continue: "Продолжить",
    signOut: "Выйти",
    demoClinic: "Демо-клиника",
    soon: "Появится в следующей сборке",
    offline: "Нет интернета. Данные могут быть неактуальны.",
    loading: "Загружаем…",
  },
  welcome: {
    title: "MyDoc",
    subtitle: "Запись к врачу, приёмы и результаты во всех клиниках, подключённых к MyDoc.",
    patient: "Войти как пациент",
    doctor: "Войти как врач",
    firstVisit: "Записаться без аккаунта",
    firstVisitHint: "Первая запись в клинику — по ФИО, ИИН и номеру WhatsApp",
  },
  login: {
    phone: "Номер телефона",
    phoneHint: "Номер, который указан в клинике и подключён к WhatsApp",
    password: "Пароль",
    showPassword: "Показать пароль",
    hidePassword: "Скрыть пароль",
    submit: "Войти",
    patientTitle: "Вход для пациента",
    patientPasswordHint: "Пароль приходит в WhatsApp после первой записи в клинику.",
    doctorTitle: "Вход для врача",
    doctorPasswordHint: "Пароль выдаёт главный управляющий клиники.",
    tabPassword: "Пароль",
    tabOtp: "Код в WhatsApp",
    getCode: "Получить код",
    code: "Код из WhatsApp",
    codeSent: "Код отправлен в WhatsApp на номер {{phone}}.",
    resendIn: "Отправить код ещё раз через {{seconds}} с",
    resend: "Отправить код ещё раз",
    changePhone: "Изменить номер",
    demoAccounts: "Тестовые аккаунты",
    demoAccountsHint: "Демо-режим. Нажмите, чтобы подставить телефон и пароль.",
    invalidPhone: "Введите номер полностью: +7 и 10 цифр",
  },
  consent: {
    title: "Согласие на обработку персональных данных",
    body:
      "MyDoc показывает ваши записи, приёмы и документы из клиник, где у вас есть карточка. " +
      "Медицинские данные остаются в МИС клиники и не сохраняются в приложении. " +
      "Сервер приложения хранит только номер телефона и данные входа.\n\n" +
      "Нажимая «Принимаю», вы соглашаетесь на обработку персональных данных по Закону " +
      "Республики Казахстан «О персональных данных и их защите». Согласие можно отозвать в клинике.",
    accept: "Принимаю",
  },
  role: {
    title: "Как продолжить?",
    subtitle: "У вас есть доступ и как у пациента, и как у врача. Роль можно сменить в профиле.",
    patient: "Как пациент",
    patientHint: "Мои записи, медкарта, платежи",
    doctor: "Как врач",
    doctorHint: "Расписание, приёмы, протоколы",
    switch: "Сменить роль",
  },
  clinic: {
    choose: "Выберите клинику",
    change: "Сменить",
    branch: "Филиал «{{name}}»",
    allBranches: "Все филиалы",
    none: "Нет подключённых клиник с вашей карточкой",
    noneHint: "Запишитесь в клинику — она появится здесь после первой записи.",
  },
  patient: {
    tabs: {
      home: "Главная",
      book: "Записаться",
      appointments: "Мои записи",
      records: "Медкарта",
      more: "Ещё",
    },
    myAppointments: "Мои записи",
    greeting: "Здравствуйте, {{name}}",
    nextVisit: "Ближайшая запись",
    noVisits: "Ближайших записей нет",
    book: "Записаться к врачу",
  },
  doctor: {
    tabs: { schedule: "Расписание", inbox: "Входящие", profile: "Профиль" },
    today: "Сегодня",
    noClinics: "Нет доступа ни к одной клинике",
  },
  profile: {
    phone: "Телефон",
    clinics: "Клиники",
    payments: "Платежи и чеки",
    bonuses: "Бонусы",
    waitlist: "Лист ожидания",
    notifications: "Уведомления",
  },
  session: {
    expiredTitle: "Сессия истекла",
    expiredBody: "Войдите заново, чтобы продолжить. Это защищает ваши данные.",
    signInAgain: "Войти заново",
  },
};

export type Translations = typeof ru;
