# HANDOFF — с чего продолжить (состояние на 11 дек 2026, утро Алматы)

Этот файл — для агента (Claude Code и др.), который продолжает работу. Сначала прочитай
`AGENTS.md` целиком (бриф, правила, API MyDoc), потом этот файл. При расхождении прав
`AGENTS.md`/оригиналы в `docs/source/`, а фактическое состояние кода — здесь.

## 1. Где мы

| | |
| --- | --- |
| Репозиторий | `github.com/sayanjihoo/DuoHealth`. **Вся свежая работа — в ветке `claude/focused-dijkstra-2l9hpv`**; `main` отстаёт (~24 коммита), вливать в `main` — только с разрешения команды. CI запускается на `main` и PR |
| Покрытие ТЗ | **91%** (live 49%) — `docs/tz-coverage.md`, пересчёт `node scripts/tz-coverage.mjs` |
| Деплой | `https://mydocgateway-production.up.railway.app` (Railway, Trial, PostgreSQL подключён); `/admin` заработает после переменной `ADMIN_API_KEY` |
| Тесты | 172 (shared 38, mydoc-client 14, mock 16, gateway 104) — `pnpm test`; шлюз ещё и на PostgreSQL: `TEST_DATABASE_URL=… pnpm --filter @mydoc/gateway test` (110, в CI — сервис `postgres:16`) |
| Фазы AGENTS.md §16 | 0, 1, 2 — готовы по коду; 3 (шлифовка, сдача) — документы готовы, сдача за людьми |
| Дедлайн | **13 дек 23:59** форма; заморозка 18:00 → тег `v1.0`; после 23:59 в `main` не пушить |
| Автор коммитов | все коммиты агента — «DuoTech Agent». Положение п. 5.5: нужен вклад команды — люди коммитят от своих аккаунтов (Саян `sayanjihoo`, Адиль) |

Проверено вживую (web-сборка → настоящий шлюз → мок, Playwright): сценарий пациента, сценарий
врача, лист ожидания, медкарта/файлы/бонусы. **На реальных iPhone/Android не запускалось** — у
агента нет устройств. Docker-образ в среде агента не собрать (нет Docker), но на Railway он собран и работает.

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

## 5. Что осталось — по приоритету

### Блокируют сдачу — делают люди (агент готовит и подсказывает)
- [ ] **Вопросы экспертам до 11 дек** — текст в `docs/questions.md` §1. Ответы вставить в §3 и
      применить (AGENTS.md §15).
- [ ] **Проживание в СКО** (Положение п. 1.4) — уточнить у организаторов до 12 дек.
- [x] **Деплой** на Railway → `https://mydocgateway-production.up.railway.app`, адрес в `eas.json`.
- [x] **PostgreSQL на Railway** — подключён 10 дек (`/health` → `"storage":"postgres"`), запись
      пережила Restart и редеплой.
- [ ] **APK** `eas build -p android --profile preview` (`docs/release.md`).
- [ ] **iOS:** поднять Expo Go через Metro-туннель, проверить ссылку с iPhone вне Wi-Fi команды и оставить туннель активным на модерации (`docs/release.md`).
- [ ] **GitHub Pages** (`main`, `/docs`) + заполнить `LINKS` в `docs/demo/index.html`.
- [ ] **Презентация** (обязательна, п. 3.5) — можно собрать по `docs/demo-script.md` и `README.md`.
- [ ] Видео-страховка сценария на телефоне.
- [ ] Проверка на реальных iPhone и Android → прислать агенту всё, что выглядит не так.

### Агенту — когда появится адрес деплоя
- [x] Адрес: `https://mydocgateway-production.up.railway.app` (Railway, Trial до ~9 янв) — в `eas.json`,
      `/health`, `/`, `/docs`, `/demo-mis` отвечают 200; 10.1 → live.
- [x] `walk_doctor` против деплоя прошёл. `walk_waitlist` зависит от времени суток: вечером раньше
      записи на завтра 09:15 окон нет — это не ошибка.
- [ ] 11.5 — по факту проверки на устройствах.

### Агенту — код (по пользе для оценки)
1. ~~Push-уведомления~~ — сделано (код и тесты). Осталось людям: Firebase + FCM V1 в EAS, `projectId`
   (`docs/release.md` → «Push»), проверка на телефонах.
2. ~~Первая запись в новую клинику~~ — сделано: анкета в мастере записи (вошедший пациент) и
   «Записаться без аккаунта» на первом экране (`/guest-book`), шлюз `patient/firstVisit.ts`,
   `routes/public.ts`. Живая клиника из переменных `MYDOC_CLINIC_<ID>_*` (`clinics/env.ts`).
3. ~~PostgreSQL-хранилище~~ — сделано: `storage/postgres.ts`, контрактные тесты на обоих
   хранилищах, демо-сервер переживает перезапуск вместе с «Демо-МИС». Осталось людям — шаг 4а
   в `docs/deploy.md`.
4. ~~Документы врача (ТЗ 5.10)~~ — сделано (демо): «Приём» → «Справки и документы», справка по
   шаблону вида `certificate`, черновик → подпись (PNG подписи и печати из МИС), пациент видит
   подписанную в «Документах». Шлюз `doctor/documents.ts`, мок `routes/documents.ts`, PNG — `apps/mock-mydoc/assets`
   (генератор `scripts/demo-seal-assets.py`), e2e `scripts/e2e/walk_documents.py`.
5. ~~Казахский язык~~ — сделано: весь интерфейс на `kk`/`ru`, переключатель на первом экране и в профиле.
   Осталось людям: вычитка носителем языка.
6. ~~Шлифовка (Фаза 3)~~ — сделано: офлайн (ожидание сети и автодогрузка, плашки), «Размер
   текста», аудит доступности `a11y_audit.py` — 0 замечаний. Осталось людям: проверка с чужого
   телефона (VoiceOver/TalkBack, крупный системный шрифт).
7. ~~Подключение клиники без консоли~~ — сделано: страница `/admin` на шлюзе (`admin/page.ts`,
   `routes/admin.ts`, `GET`/`POST /v1/admin/clinics`), e2e `walk_admin.py`. Осталось людям:
   переменная `ADMIN_API_KEY` в Railway (`docs/deploy.md`).
8. ~~«Готовы результаты приёма» (ТЗ 4.11)~~ — сделано: событие `visit.results` при итоговом
   протоколе и подписанном документе (`Notifications.visitResults`), баннер на «Главной» и строка
   во входящих ведут к приёму с протоколом; e2e `walk_results.py`.

### Перед сдачей (13 дек)
- [ ] `pnpm install && pnpm lint && pnpm typecheck && pnpm test` на чистом клоне.
- [ ] Поиск секретов в истории (`git log -p | grep -iE "token|secret|password"` — только тестовые заглушки).
- [ ] Пересчитать покрытие, обновить цифры в `README.md` и `docs/demo/index.html` (`#coverage`).
- [ ] 18:00 — заморозка, тег `v1.0`; форма до 21:00; ссылка в форме — страница демо.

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
