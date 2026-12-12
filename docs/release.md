# Мобильные версии для модерации 14 декабря

Проверяющим нужны работающие версии для Android и iOS. Подписанный ARM64 APK опубликован в GitHub. Для новой сборки доступен профиль EAS preview. Для iOS организаторы рекомендуют Expo Go через
Metro-туннель. Обе версии используют HTTPS-шлюз, указанный в `apps/mobile/eas.json`.
Сведения о тестовых клиниках и источнике записи приведены в [инструкции по деплою](deploy.md).

## Android — APK по прямой ссылке

Опубликованный APK скачан без входа и проверен подписью и SHA-256. [Релиз Android для жюри](https://github.com/sayanjihoo/DuoHealth/releases/tag/android-preview-0.1.0-jury).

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

## iOS через Expo Go

Демо-образ шлюза также собирает JavaScript и ресурсы iOS для запуска через Expo Go без
активного Metro. Адрес манифеста после развёртывания — `https://<шлюз>/expo-go-ios/manifest.json`.
Из корня репозитория проверьте манифест, заголовки и контрольные суммы JavaScript и ресурсов:

```bash
node scripts/verify-expo-go-ios.mjs https://mydocgateway-production.up.railway.app
```

При успехе команда выводит ссылку `exps://` для Expo Go. Откройте её на физическом iPhone с
внешней сети. Если команда выводит `expected JSON, received text/html`, шлюз обслуживает
веб-страницу по этому адресу. Серверный прогон подтверждает отдачу файлов. Установку и оба сценария проверьте на физическом iPhone.
На других стендах передайте `--build-arg EXPO_IOS_API_URL=https://<шлюз>` при сборке Docker.

### Предпросмотр чата анализов на iPhone

Команда может открыть отдельный учебный проект Expo Go. Войдите демо-пациентом и пройдите
«Медкарта → Анализы → Пояснить анализ → Общий анализ крови → Обсудить анализ».
В предпросмотре Qwen формулирует основную реплику с учётом вопроса и контекста. Если модель занята или недоступна,
чат показывает готовое пояснение с пометкой «Локальный режим». [Открыть страницу запуска](https://mydocgateway-production.up.railway.app/expo-go-ios/lab-chat-preview).

Команда ниже проверяет отдельный манифест и его файлы.

```bash
node scripts/verify-expo-go-ios.mjs https://mydocgateway-production.up.railway.app/expo-go-ios/lab-chat-preview.json
```

Ссылка на странице жюри продолжает открывать обычный проект Expo Go с действующими правилами выпуска.

Для работы с Metro запустите туннель из корня репозитория на компьютере команды:

```bash
pnpm install --frozen-lockfile
cd apps/mobile
npx expo login
EXPO_PUBLIC_API_URL=https://mydocgateway-production.up.railway.app npx expo start --go --tunnel
```

Флаг `--go` выбирает Expo Go при установленном `expo-dev-client`. Обычный `--tunnel` создаёт
подписанную ссылку Expo. Expo CLI также поддерживает транспорт `--tunnel ngrok`. В SDK 58 при
открытии проекта разработки на физическом iPhone аккаунт в Expo Go должен совпадать с аккаунтом в Expo CLI.

На iPhone установите Expo Go с поддержкой SDK 58 и откройте QR из терминала. Скопируйте
ссылку, которую выдал Expo CLI, и проверьте её на iPhone проверяющего или на другом устройстве
с внешней сети до отправки в форму.
Оставьте компьютер включённым, без перехода в спящий режим, и держите Metro и туннель
активными весь период проверки. Если адрес изменится, обновите ссылку и QR.

Входящие обновляются в Expo Go. Для проверки системных push нужна нативная сборка
с настроенными APNs или FCM.

## Ссылки и проверка перед сдачей

- **Android (GitHub)** — URL публичного репозитория, где проверяющий найдёт прямую ссылку на APK.
- **iOS (Expo Go)** — проверенная `exps://`-ссылка на сборку или URL туннеля для запуска на iPhone, при необходимости также QR.
- В форме с одним полем URL укажите страницу демо с обеими кнопками. Обе подписанные ссылки
  добавьте также в описание решения. Настройка кнопок описана в [инструкции по деплою](deploy.md).
- С внешней сети установите APK и откройте Expo Go по той же ссылке, которую получит жюри.
  На каждом устройстве пройдите вход пациента, запись и просмотр протокола, затем вход врача и
  просмотр расписания. Для живого MyDoc проверяйте сценарий с подготовленными тестовыми данными.
