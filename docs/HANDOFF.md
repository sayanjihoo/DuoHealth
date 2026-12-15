# HANDOFF — с чего продолжить (состояние на 14 дек 2026, финал MedTech)

Этот файл — для агента (Claude Code и др.), который продолжает работу. Сначала прочитай
`AGENTS.md` целиком (бриф, правила, API MyDoc), потом этот файл. При расхождении прав
`AGENTS.md`/оригиналы в `docs/source/`, а фактическое состояние кода — здесь. Разделы 2–4 и 6–7
описывают основу (до 11 дек) и по-прежнему верны; актуальное состояние — §1 и §5.

## 1. Где мы

| | |
| --- | --- |
| Ветка разработки | `claude/ecstatic-newton-cvl1lh` = `main` (`ff5a0ff`, хотфикс страницы жюри) + тег `infinity-ai-final-0.1.0` (`659fa1b`) + работа к финалу. `main`, теги `jury-mvp-0.1.0`/`infinity-ai-final-0.1.0`, Railway и мобильные бинарники **не трогать** без решения команды |
| Старая ветка | `claude/focused-dijkstra-2l9hpv` — история до 11 дек, полностью заменена `main`; не продолжать |
| Тесты | `pnpm test` — **366 PASS, 2 SKIP** (shared 150, mydoc-client 14, mock 16, gateway 186; LOCAL VERIFIED, 15 дек); на PostgreSQL 16 `TEST_DATABASE_URL=… pnpm --filter @mydoc/gateway test` — 177 PASS (14 дек) |
| Живой MyDoc | Тестовый подписчик, филиалы MD (id 2) и MD‑2 (id 19). Чтение каталога и одна согласованная запись подтверждены 13 дек (`docs/production/evidence/p0-mydoc.jsonl`). Из облачной среды агента `api.my-doc.kz` и Railway **недоступны** (сеть) и токена нет — живые прогоны делает владелец |
| Пилот | `PILOT_CANDIDATE_BLOCKED` — см. ворота ниже |

### Ответ на замечания жюри (15 дек)

Подробно, по каждому замечанию — `docs/jury-improvements.md`. Коротко: черновики протокола
врача на живой клинике (в MyDoc не уходят, итоговый отклоняется), ИИН как главный ключ карточки
(`MYDOC_ACCOUNT_<KEY>_IIN`), сессии live-demo можно держать в PostgreSQL, сводка дня у врача,
независимый набор Infinity на 105 запросов, EAS-профиль `live-demo-testflight`.

### Что добавлено к финалу (14 дек)

- **Приёмочная проверка MyDoc только на чтение** — `pnpm --filter @mydoc/gateway mydoc:acceptance`
  (`src/verify/mydocReadOnly.ts`, тесты `verifyMyDoc.test.ts`). Два филиала, врач ↔ филиал
  (`/users?branche_id`), специальности (`/userpositions` → `/positions`), услуги против полного
  `/services`, окна не в прошлом, история визитов и осмотров одобренной карточки без смешения
  пациентов. Транспорт пропускает только GET; отчёт `LIVE_MYDOC` только для `api.my-doc.kz`.
  Инструкция — `docs/audit/MYDOC_CONTRACTS.md`.
- **«Врачи и специальности» филиала** — `GET /v1/public/clinics/:id/specialists?branchId=` и
  переключатель на шаге услуги мастера записи. Врачи — только те, кого MyDoc вернул в
  `/bookingstaff` для услуг филиала, по зарегистрированной должности. Строка «Данные MyDoc на 14:05»
  (`catalogFreshness` в shared), предупреждение при возрасте > 15 мин или неполном чтении.
  Выбор услуги у врача ведёт в обычный шаг времени с этим врачом. Браузер: `scripts/e2e/walk_specialists.py`.
- **Вход реальным пациентом и врачом клиники (требование заказчика по видео 14 дек)** —
  `src/auth/clinicAccounts.ts`, `src/auth/accountsEnv.ts`, тесты `clinicAccounts.test.ts`.
  В API MyDoc нет проверки пароля, поэтому шлюз сверяет выданный клиникой пароль из переменных
  `MYDOC_ACCOUNT_<KEY>_*` (в памяти только argon2-хэш) и сразу находит человека в живой МИС:
  пациента — единственную карточку с этим телефоном в `/patients`, врача — по `USER_ID` или по
  логину `username` в `/users`. Дальше всё читается из МИС; при недоступности МИС — ошибка, а не
  подстановка. OTP для таких аккаунтов отключён (501). **Пароли и телефоны реальных людей — только
  в переменных сервиса**, не в репозитории.
- **Профиль `live-demo`** (`config.ts`) — отдельный стенд финала: только клиники из
  `MYDOC_CLINIC_*`, нужны аккаунты, запрещены демо-клиники, гостевая запись, чат лаборатории,
  лимит < 500 мс; память вместо БД. `Dockerfile.live` + `railway.live.json` — новый сервис Railway,
  демо-сервис не меняется. `server.ts` раздаёт веб-сборку (`WEB_DIST_DIR`) и iOS-бандл Expo Go
  (`EXPO_GO_IOS_DIR` + `PUBLIC_URL`). EAS-профиль `live-demo` (пакет `kz.duotech.mydoc.livedemo`,
  сборка без настоящего адреса стенда падает). Пошагово — `docs/deploy.md`, «Живой стенд финала».
- **Аудит экранов на живой клинике** (веб, синтетический МИС в роли клиники `md`, профиль
  `live-demo`): вход, главная, записи, прошедший визит, медкарта, мои данные, платежи, бонусы,
  лист ожидания, расписание врача и приём — работают или честно пишут «Требует метода API MyDoc».
  Исправлено: подсказка пароля пациента («выдаёт регистратура»), вкладка «Код в WhatsApp» у врача
  скрыта вне демо, Infinity для реальных пациентов — правила на устройстве без внешней модели,
  поиск по клиникам МИС, метка «данные из МИС»; синтетические кнопки-примеры только при демо-клиниках.

### Ворота приёмки (14 дек)

Классы доказательств: LOCAL VERIFIED · DEMO VERIFIED · LIVE MYDOC VERIFIED · PHYSICAL DEVICE VERIFIED · OWNER REPORTED · PARTIAL · BLOCKED · NOT RUN.

| Ворота | Статус | Основание и что нужно |
| --- | --- | --- |
| 1. Инженерия | **PASS** (LOCAL VERIFIED) | lint 0 ошибок, typecheck, 352/2 SKIP, PostgreSQL 177, web-экспорт и браузерный прогон `walk_specialists` на синтетике. Нативные сборки Android/iOS в этой среде не собирались (нет Android SDK/Xcode и ключей) |
| 2. Интеграция MyDoc | **PARTIAL** | LIVE MYDOC VERIFIED 13 дек: каталог MD/MD‑2 и одна запись + чтение `/journal`. Вход реальным пациентом/врачом с привязкой к МИС — LOCAL VERIFIED (тесты, браузер на синтетике); на живом подписчике NOT RUN (стенд не развёрнут). NOT RUN: `mydoc:acceptance` на живом подписчике (нужен токен у владельца). BLOCKED: сверка в настольной МИС оператором; трактовка 900/600 с |
| 3. Безопасность | **PARTIAL** | Серверные проверки ролей и изоляции покрыты тестами (LOCAL VERIFIED). Метода входа в API MyDoc нет: на стенде финала пароль выдаёт клиника, шлюз хранит хэш и привязывает к записи МИС (временная схема, не замена входу MyDoc); независимый аудит NOT RUN |
| 4. Мобильные | **PARTIAL** | Android Universal APK опубликован — работа OWNER REPORTED; Samsung Galaxy A13 и Honor — NOT RUN (нужна ведомость по моделям). iPhone 32/32 через Expo Go — OWNER REPORTED; Expo Go не является самостоятельной iOS-сборкой, TestFlight — BLOCKED (Apple Developer Team) |
| 5. Инфраструктура и право | **BLOCKED** | Нужны согласованный хостинг, отдельные среды и соглашение об обработке данных с MyDoc |
| 6. Контролируемый пилот | **BLOCKED** | Зависит от 2–5 и решения заказчика |
| 7. Приёмка заказчиком | **NOT RUN** | Нужен показ и решение MyDoc |

### Требования MyDoc к финалу — что показать и чем подтверждено

| Требование | Готово в коде | Доказательство сейчас | Что сделать владельцу |
| --- | --- | --- | --- |
| 1. Два реальных филиала, специальности, врачи | Каталог, «Врачи и специальности», строка свежести | LIVE (13 дек): MD 19 услуг, MD‑2 1 услуга, по 2 врача на проверенную услугу | `MYDOC_TEST_TOKEN=… MYDOC_TEST_BRANCH_IDS=2,19 pnpm --filter @mydoc/gateway mydoc:acceptance -- --out acc.json`, приложить обезличенный итог |
| 2. Карточка и история визитов | `/journal`, `/patientseeing`; вход реальным пациентом и врачом (`MYDOC_ACCOUNT_*`, профиль `live-demo`) | `/journal?patient_id=` подтвердил фильтр (13 дек). Вход и экраны истории — LOCAL VERIFIED на синтетике; на реальной карточке NOT RUN | Развернуть стенд по `docs/deploy.md` («Живой стенд финала») с данными пациента и врача, которые дал заказчик; войти и проверить историю и расписание |
| 3. Android и iOS | APK опубликован, профили EAS есть | OWNER REPORTED | Ведомость по моделям (A13, Honor), сборка TestFlight или Expo Go с честной подписью «Expo Go» |
| 4. Поток MyDoc → шлюз → приложение | Да, с лимитом 1 запрос / 2 с | LIVE для каталога и одной записи | Новые записи, отмены и переносы — только с отдельного разрешения |

## 2. Что сделано (кратко)

**Пациент:** вход (демо) → клиники с карточкой (поиск по ИИН) → мастер записи (филиал → услуга →
врач → день/время → подтверждение, 5 касаний, `Idempotency-Key`) → «Мои записи» из всех клиник,
перенос, отмена с причиной (правило: не позже чем за 2 ч) → медкарта: приёмы/протоколы (live),
анализы/документы/снимки (demo) → платежи и чеки по клинике (live), бонусы (demo) → «Мои данные»
(live, только просмотр) → уведомления → лист ожидания.

**Врач:** вход паролем/кодом 000000 (демо) → расписание по дням (`/journal?master_id=&day=`) →
приём: «пришёл / не пришёл» (demo) → карточка (ИИН маскирован) и история в клинике → протокол по
шаблону: 7 типов полей, обязательность, черновик/итоговый (demo) → входящие с бейджем.

**Сервер:** лента изменений `/journaldatalog` (опрос 20 с) → нейтральные уведомления + сброс кэша
слотов + лист ожидания; демо-деплой одним процессом (`src/demo-server.ts`): web-версия на `/`,
API `/v1`, Swagger `/docs`, «Демо-МИС» `/demo-mis`.

**Push (ТЗ 8.2):** `expo-notifications` в приложении, `expo-server-sdk` на шлюзе. Каждое событие →
входящие + push по матрице каналов (`NOTIFICATION_MATRIX` в shared: что шлёт WhatsApp — push
выключен по умолчанию). Устройство привязано к сессии и активной роли; тексты — `neutralPushText`.
Экран «Настройки уведомлений» у обеих ролей; после записи в лист ожидания — кнопка «Сообщить
push-уведомлением». Нужны ключи FCM/APNs и `projectId` EAS — шаги людей в `docs/release.md`.

**Документы для жюри:** `README.md`, `docs/{tz-coverage,api-usage,api-gap-proposal,security,
limitations,pilot-plan,demo-script,judge-qa,deploy,release,questions}.md`, страница демо
`docs/demo/index.html` (ссылки — объект `LINKS` в конце файла).

## 3. Карта кода (что добавлено после Фазы 0)

```
packages/shared/src/
  api/patient.ts      схемы API пациента (запись, записи, визиты, платежи, файлы, бонусы, профиль)
  api/doctor.ts       расписание, карточка/история, шаблоны, протокол, статус приёма
  api/inbox.ts        входящие и лист ожидания
  protocol.ts         validateProtocolValues — ОДИН валидатор для приложения, шлюза и мока
packages/mydoc-client/src/
  proposed.ts         ProposedMethods: /x-proposed/* (шаблоны, протоколы, статус, документы,
                      анализы, медиа, бонусы) — только для клиник с capability "demo"
apps/gateway/src/
  clinics/directory.ts  кэш справочников клиники: врачи, должности, услуги, слоты (30 с),
                        имена пациентов для расписания (10 мин); warmUp при старте
  patient/appointments.ts  availability, create (идемпотентность + сверка /journal при потере
                           ответа), reschedule, cancel, списки; CHANGE_CUTOFF_MINUTES = 120
  patient/records.ts    визиты, протокол (только итоговые), платежи, файлы, бонусы, профиль
  doctor/service.ts     расписание, приём, статус, карточка/история, шаблоны, протокол
  sync/worker.ts        SyncWorker — лента /journaldatalog → inbox, слоты, waitlist
  waitlist/service.ts   Waitlist — подписка, поиск окна, предложения (≤3), accept, sweep 10 мин
  notifications/service.ts  Notifications.deliver(item) — ЕДИНСТВЕННЫЙ путь события к человеку:
                        входящие + push (настройки, живая сессия, та же роль); устройства, настройки
  notifications/push.ts ExpoPushSender | DisabledPushSender (PUSH_PROVIDER=off) | MemoryPushSender (тесты:
                        `h.push.sent`, `h.push.unregistered`)
  routes/notifications.ts  /v1/devices, /v1/notification-settings
  routes/{patient,doctor,inbox}.ts  маршруты; demo-server.ts — демо «всё в одном»
  storage/{types,memory,postgres}.ts  Storage: память | PostgreSQL (pg, миграции MIGRATIONS под
                        advisory-lock); createStorage(config) в app.ts
  demo/misState.ts      снимок мока «Демо-МИС» в storage.snapshots (только demo-server + postgres)
  test/{patient,doctor,waitlist,auth,storage}.test.ts  интеграционные тесты через harness (inject,
                        без сети); с TEST_DATABASE_URL — на PostgreSQL, у каждого harness своя схема
apps/mock-mydoc/src/routes/
  proposed.ts   шаблоны/протоколы/статус приёма (PUT /appointments/:id/status)
  records.ts    документы/анализы/медиа/бонусы (из прошедших визитов) + /demo-files/*
apps/mobile/src/
  api/{patient,doctor,inbox}.ts   хуки TanStack Query (ключи всегда с userId и clinicId)
  app/(patient)/(tabs)/{home,appointments,records,more}.tsx   4 вкладки
  app/(patient)/{book,payments,bonuses,waitlist,notifications,my-data}.tsx,
      appointment/[clinicId]/[id].tsx, reschedule/…, visit/…
  app/(doctor)/(tabs)/{schedule,inbox,profile}.tsx, d/{visit,patient,protocol}/[clinicId]/[id].tsx
  components/  AppointmentCard, SlotPicker, ProtocolForm, InboxView, WaitlistJoin, FileList, Pieces
  lib/format.ts  даты (UTC+5, «Сегодня/Завтра»), деньги, статусы
  lib/push.ts / push.web.ts  expo-notifications (нативно) / заглушка для web — Metro берёт .web.ts
  components/PushBridge.tsx  тихая регистрация телефона, переход во входящие по нажатию на push
  api/notifications.ts       настройки, usePushOnThisPhone (включить/выключить, флаг отказа в SecureStore)
app.config.ts  подставляет GOOGLE_SERVICES_JSON (EAS-переменная) в Android-сборку
scripts/check-routes.mjs   в `pnpm lint`: падает, если два экрана дают один URL
scripts/e2e/               Playwright-прогоны web-сборки (см. §6)
```

Возможности клиник (`CapabilityMap`, `http/context.ts`): live-клиника — `booking/records/payments/
events: live`, остальное `unavailable`; демо-клиника — плюс `auth, protocols, visitStatus,
documents, labResults, media, bonuses: demo`. Добавил ключ `visitStatus`. Старые записи клиник
дополняются `fullCapabilities()` (схема zod исчерпывающая).

## 4. Подводные камни (на них уже наступали)

1. **Expo Router: группы не меняют URL.** `(patient)/inbox` и `(doctor)/(tabs)/inbox` — оба `/inbox`,
   переход молча уходит в чужую группу. Поэтому у пациента `/notifications` и `/my-data`, у врача
   детали под `d/…`. `pnpm lint` теперь это ловит.
2. **CORS:** `@fastify/cors` по умолчанию пускает только GET/HEAD/POST. Явно заданы
   PUT/PATCH/DELETE и заголовок `Idempotency-Key` (`app.ts`), есть тест. Нативным приложениям CORS
   не нужен, демо-сервер — тот же origin.
3. **«Сегодня» без времени:** MyDoc отдаёт сегодня в `available_dates`, даже если все старты ближе
   30 мин к «сейчас». `availability()` выкидывает такой день из любого ответа (тест есть).
4. **Черновики протоколов:** мок пишет и черновик в `/patientseeing` (status 0) — пациенту
   показываем только `status = 1` по ответу заказчика от 11 дек (`docs/questions.md`).
5. **Ошибки сети ≠ ошибки полей:** `ApiError.fields` — только для `VALIDATION`; причина сети — в
   `Error.cause`.
6. **Web не помнит вход** после перезагрузки страницы (токены только в памяти) — в e2e переходи
   по интерфейсу, не через `page.goto(путь)`.
7. **RN-web держит скрытые экраны в DOM** — в Playwright дубликаты; бери `.last` или
   `[aria-label^='…']`.
8. **Хранилище: память или PostgreSQL.** По умолчанию `STORAGE=memory` — перезапуск сбрасывает всё
   (в dev `tsx watch` перезапускает при любом сохранении). С `STORAGE=postgres` шлюз хранит таблицы
   в базе, а `demo-server` — снимок мока (`demo/misState.ts`): любой не-GET к моку → сохранение
   через 1,5 с, при SIGTERM — сразу. Снимок старше `DEMO_STATE_MAX_AGE_DAYS` (7) → свежие сиды +
   `storage.resetClinic` (иначе курсор ленты и входящие ссылаются на записи, которых нет). Новый
   метод в `Storage` — реализовать в обоих хранилищах и добавить в контракт `storage.test.ts`.
   Новые таблицы — только новой миграцией в конце `MIGRATIONS`, старые не править.
9. **Тесты:** `SYNC_INTERVAL_MS=0` и `MYDOC_MIN_TIME_MS=0` в harness; ленту крутить вручную
   `h.deps.sync.tick()`; часы шлюза — `createHarness({ now })` (у мока часы реальные).
10. `lru-cache` нельзя (лицензия BlueOak) — свой `TtlCache`. Новые зависимости — только
    MIT/Apache/BSD/ISC + `node scripts/third-party.mjs` (обновляет `THIRD_PARTY.md`).
11. **Push не проверить в web/Expo Go** — только в сборке с `projectId` EAS и ключами. В браузере экран
    настроек показывает «Push недоступны в этой версии» — это ожидаемо.
12. Новые события для людей — только через `deps.notifications.deliver`, не `storage.inbox.add`,
    иначе push молча не уйдёт.
13. В `.tsx` не вставляй литералы неразрывных пробелов — `no-irregular-whitespace`; используй
    `String.fromCharCode` (см. `lib/format.ts`).
14. Мастер записи — `components/BookingWizard.tsx`, общий для кабинета и гостя; каталожные хуки
    (`useBookingServices` и др.) берут префикс API из `<BookingScope>` («patient» / «guest»).
    Выбор клиники в мастере хранится отдельно (`activeClinic.booking`), иначе экраны кабинета
    (только клиники с карточкой) «перетягивают» активную клинику.
15. **Тексты интерфейса — только через `tr("Русский текст")`** (или `N_()` для таблиц вне
    компонента + `tr(x)` при показе) и с переводом в `i18n/kkDict.ts`. `pnpm lint` падает, если
    у текста нет казахского варианта или русская строка осталась без `tr`. Календарные слова —
    `calendar()` в `lib/format.ts`. Смена языка пересоздаёт экраны (`Fragment key` в `_layout`).
16. `demo-server.ts` пересылает файлы мока через `res.rawPayload`, не `res.body`: строка портит PNG
    (подпись и печать не показывались). Бинарные ответы `inject()` — только `rawPayload`.
17. **«Загружается» — только `awaitingData(query)`** (`lib/queryState.ts`), не `query.isLoading`.
    Без сети запросы ждут (TanStack `onlineManager` ← `expo-network`, `lib/network.ts`), а у
    ожидающего запроса `isLoading === false` — экран был пустым. `LoadingState` сам пишет «Нет
    интернета…», мутации без сети падают сразу (`networkMode: "always"`).
18. **Текст — только `AppText`** (и `Field` для ввода): там размер из настройки «Размер текста»
    (`state/textSize.ts`) и потолок системного масштаба для крупных вариантов. Голый `<Text>` не
    вырастет. Фиксированная `width` у колонок с текстом ломается на крупном тексте — `minWidth`.
19. **Web собирается одним файлом** (`app.json` → `expo-router` → `asyncRoutes.web: false`):
    с подгрузкой экранов по требованию без сети или после нового деплоя (старые файлы удалены)
    экран открывался белым.
20. **Тексты, которые шлёт шлюз** (входящие, названия настроек уведомлений) — только в
    `packages/shared/src/texts.ts`: приложение показывает их через `tr()`, а `pnpm lint` требует для
    каждого казахский вариант. Новый текст строкой прямо в коде шлюза останется русским в
    казахском интерфейсе.
21. **Филиалы живого подписчика:** MD — `id 2`, MD‑2 — `id 19`. Должности (`/positions`,
    `/userpositions`) привязаны к филиалу: врач двух филиалов может иметь должность только в одном,
    поэтому специальность врача ищется по всему подписчику (`registeredPositions`).
22. **Тест с ошибкой MyDoc:** HTTP 500 повторяется клиентом с паузами (0,4 + 0,8 с на запрос) —
    на PostgreSQL такой тест упирается в 5 с vitest. Для отказа используй документированный ответ
    `200 + IsSuccess:false`: он не повторяется.

## 5. Что осталось — по приоритету (14 дек)

0. **Развернуть живой стенд финала** (`docs/deploy.md`, «Живой стенд финала»): новый сервис Railway
   с `railway.live.json`, токен MyDoc и аккаунты пациента и врача — в Variables. Проверить вход
   обоими, историю пациента и расписание врача. Затем Expo Go/APK на адрес стенда.
1. **Живой прогон `mydoc:acceptance`** владельцем на MacBook с токеном тестового подписчика (только
   чтение) — закрывает требование 1 и проверяет ложные срабатывания проверок на реальных данных.
   Ожидаемые предупреждения: `services.duration` или журнал (900/600 с) — фиксировать, не «чинить».
2. **Одобренная демонстрационная карточка** от MyDoc → тот же прогон с `MYDOC_TEST_PATIENT_ID`
   (требование 2). Без согласованного входа история в приложении показывается только на демо-МИС.
3. **Сверка контрольной записи** оператором в настольной МИС по закрытой квитанции.
4. **Мобильная ведомость**: APK на Samsung Galaxy A13, Honor и ещё одном Android; iPhone —
   TestFlight (нужен Apple Developer Team) или Expo Go с явной пометкой. Записать модель, ОС,
   сборку, результат по каждому шагу демо.
5. **Сборка с «Врачами и специальностями»** для телефонов — изменения этой ветки не входят в
   опубликованные бинарники; выпуск только по решению команды.
6. P3 (после обязательного): оценка Infinity на ≥100 независимых запросах (RU/KZ, опечатки,
   инъекции) с сравнением правила/модель/гибрид; синтетический эксперимент листа ожидания.

## 6. Как запускать и проверять

```bash
pnpm install
cp .env.example .env
pnpm dev                       # мок :4010 + шлюз :8080 (MYDOC_MIN_TIME_MS=300 pnpm dev — быстрее)
pnpm lint && pnpm typecheck && pnpm test
# те же тесты шлюза на PostgreSQL (нужна пустая база; каждый прогон — в своей схеме, потом удаляется)
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/mydoc_test pnpm --filter @mydoc/gateway test

# web-сборка против локального шлюза (CORS_ORIGINS=http://localhost:8081 в .env уже есть)
cd apps/mobile && EXPO_PUBLIC_API_URL=http://localhost:8080 CI=1 npx expo export --platform web --output-dir /tmp/web
python3 scripts/e2e/serve_spa.py /tmp/web 8081 &
pip install playwright && python3 -m playwright install chromium
python3 scripts/e2e/walk_doctor.py /tmp/shots       # пациент записался → врач → протокол
python3 scripts/e2e/walk_waitlist.py /tmp/shots     # «Хочу раньше» → предложение → перенос
python3 scripts/e2e/walk_documents.py /tmp/shots    # врач выдаёт справку с подписью → пациент видит
python3 scripts/e2e/walk_offline.py /tmp/shots      # без сети → ожидание → данные сами; размер текста
python3 scripts/e2e/walk_past_visit.py /tmp/shots   # прошедшая запись → протокол и документы приёма
python3 scripts/e2e/a11y_audit.py /tmp/shots        # доступность 19 экранов, обычный и крупный текст
ADMIN_KEY=… python3 scripts/e2e/walk_admin.py /tmp/shots  # /admin: подключить клинику → она в приложении (шлюз с ADMIN_API_KEY)
python3 scripts/e2e/walk_results.py /tmp/shots http://localhost:8080  # итоговый протокол → «Готовы результаты» → приём; входящие на казахском
python3 scripts/e2e/walk_patient.py /tmp/shots      # старый прогон пациента, селекторы могут требовать правки
CHROME_PATH=… python3 scripts/e2e/walk_specialists.py /tmp/shots http://127.0.0.1:8080  # «Врачи и специальности» → время у врача (демо-сервер)

# приёмочная проверка живого MyDoc — только чтение, токен только в переменной окружения
MYDOC_TEST_TOKEN=… MYDOC_TEST_BRANCH_IDS=2,19 pnpm --filter @mydoc/gateway mydoc:acceptance -- --out acc.json

# демо «всё в одном», как на хостинге
cd apps/mobile && EXPO_PUBLIC_API_URL=same-origin npx expo export --platform web --output-dir ../../.web-dist
cd ../gateway && WEB_DIST_DIR=../../.web-dist PUBLIC_URL=http://localhost:8080 pnpm demo
```

Скрипты e2e делают скриншоты — смотри их глазами: так были найдены 5 багов из §4.

## 7. Правила (из AGENTS.md §17, что важно помнить)

- Не выдумывать методы MyDoc: всё, чего нет в 30 методах, — только через `ProposedMethods` и
  capability `demo`, с пометкой «Демо» в интерфейсе и записью в `docs/api-gap-proposal.md`.
- Не писать «сохранено в MyDoc», если сохранено в мок (`place.source === "mock"` → «демо-МИС»).
- Каждый новый маршрут с медданными — проверка прав на сервере + тест изоляции.
- После каждой фичи: тесты → `docs/tz-coverage.md` (+ `node scripts/tz-coverage.mjs`) →
  Conventional Commit → push.
- Push без медсведений; ИИН маскировать; в логах нет ПД.
