# Сборки для телефонов (делают люди)

Агент не может запускать облачные сборки и входить в аккаунты Apple/Expo. Ниже — шаги для
команды. Перед сборкой шлюз уже должен быть задеплоен (`docs/deploy.md`), а его адрес — прописан в
`apps/mobile/eas.json` вместо `https://REPLACE-WITH-GATEWAY-HOST`.

## Android — APK по прямой ссылке

```bash
npm i -g eas-cli
cd apps/mobile
eas login                        # бесплатный аккаунт expo.dev
eas init                         # один раз: создаст проект; projectId — в app.json (см. «Push» ниже)
eas build -p android --profile preview
```

Через 10–20 минут EAS даст ссылку на APK. Её — на страницу демо и в форму сдачи. Для жюри:
«Разрешите установку из неизвестных источников, когда телефон спросит».

## Push-уведомления (Android)

Без этих шагов APK работает, но push на Android не приходят (входящие — работают).

1. [console.firebase.google.com](https://console.firebase.google.com) → новый проект → добавить
   Android-приложение с пакетом `kz.duotech.mydoc` → скачать `google-services.json`.
   **Не коммитить** — файл загружается в EAS:
   `eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment preview --visibility secret`
   (`app.config.ts` подставляет его в сборку).
2. Firebase → Project settings → Service accounts → Generate new private key → `eas credentials`
   → Android → Google Service Account → загрузить ключ для FCM V1.
3. `eas init` пишет `projectId` в конфиг. У нас есть `app.config.ts`, поэтому EAS может попросить
   добавить его вручную — вставьте в `apps/mobile/app.json` → `expo.extra.eas.projectId`. Без
   `projectId` приложение покажет «Push недоступны в этой версии».
4. Проверка: войти на телефоне → «Ещё» → «Настройки уведомлений» → «Включить push» → встать в лист
   ожидания → отменить запись этого врача на `/demo-mis` или вторым аккаунтом → push «Появилось более
   раннее время».

На шлюзе ничего настраивать не нужно (`PUSH_PROVIDER=expo` по умолчанию). `EXPO_ACCESS_TOKEN` —
только если в проекте EAS включена «enhanced push security».

## iOS

Решение команды (см. `docs/questions.md`). Без платного Apple Developer ($99) TestFlight невозможен.

**Без оплаты (Mac + iPhone команды):**

```bash
cd apps/mobile
npx expo prebuild -p ios
npx expo run:ios --device --configuration Release
```

Xcode попросит войти Apple ID (бесплатный) и выбрать команду Personal Team. Сборка живёт 7 дней —
делать **14 декабря**, чтобы хватило на финал 15-го. Push-уведомления в такой сборке не работают
(это ограничение указано в `docs/limitations.md`). Для модерации 14 декабря жюри получает web-версию
(`/` задеплоенного шлюза) и видео сценария на iPhone.

**С Apple Developer:** push работают — EAS сам создаёт ключ APNs при первой сборке (согласиться на
вопрос «Generate a new Apple Push Notifications service key?»).
`eas build -p ios --profile production` → `eas submit -p ios` → в App Store
Connect включить внешнее тестирование (первая сборка проходит Beta App Review, до 1–2 суток) →
публичная ссылка TestFlight. В «Данных для ревью» указать тестовый аккаунт:
`+7 700 000 00 01` / `demo1234`.

## Почему не Expo Go

С 12 мая 2026 Expo Go открывает проекты EAS Update только их владельцам и членам организации —
жюри не сможет открыть приложение по ссылке. Expo Go годится только для проверки командой.

## Проверка перед сдачей

- [ ] APK ставится на чужой Android и входит под `+7 700 000 00 01` / `demo1234`
- [ ] Запись с телефона видна на `https://<шлюз>/demo-mis`
- [ ] Врач `+7 700 000 01 02`, код `000000` — входит (расписание — Фаза 2)
- [ ] iPhone: то же самое
