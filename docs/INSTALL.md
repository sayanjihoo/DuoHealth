# Установка DuoHealth для конкурса

## Android 7 и новее

1. Для телефонов скачайте ARM Universal APK для ARM32 и ARM64. [Прямая загрузка](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm-universal.apk) · [Резервный APK для ARM64](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm64.apk) · [APK для x86 и x86_64](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-universal.apk)
2. Откройте файл через браузер или «Файлы». Если Android спросит, разрешите установку для этого приложения.
3. Откройте MyDoc. Сразу появится каталог. Для кабинета нажмите «Войти как пациент» или «Войти как врач» и выберите вымышленного пользователя.

## iPhone с Expo Go, совместимым с SDK 58

1. Установите Expo Go из App Store и откройте в Safari страницу жюри. [Страница жюри](https://mydocgateway-production.up.railway.app/jury/)
2. Нажмите «Открыть в Expo Go» или отсканируйте QR с другого экрана. [iOS Expo Go](exps://mydocgateway-production.up.railway.app/expo-go-ios/manifest.json)
3. Пройдите роли с вымышленными аккаунтами, перечисленными на странице жюри.

## Результат на телефонах

На физическом iPhone команда получила **32/32 PASS** через конкурсный Expo Go. Владелец подтвердил работу нового ARM Universal APK на физических Android. Полного повторного отчёта с моделями, версиями ОС и шагами для Samsung Galaxy A13 и Honor пока нет. Предыдущий ARM64 APK был несовместим с этими устройствами в первом прогоне. [Матрица устройств](audit/MOBILE_ACCEPTANCE.md)

## Физическая проверка

На каждом телефоне запишите модель, версию ОС и ссылку на сборку. Пройдите каталог без регистрации, выберите клинику, услугу, врача и время. Войдите как тестовый пациент, подтвердите демо-запись и откройте «Мои записи». Проверьте перенос и отмену на отдельной демо-записи. В расписании тестового врача найдите приём, откройте карточку и историю, заполните и сохраните учебный протокол. Вернитесь под ролью пациента и откройте опубликованный результат. Переключите язык на казахский и обратно. Отключите интернет, откройте медкарту и восстановите связь. Отправьте команде результаты проверок и шаги, на которых возникли ошибки. Используйте вымышленные данные публичной демо-среды.

## TestFlight для владельца

Для самостоятельной конкурсной версии владелец подключает Apple Developer Team и регистрирует приложение `kz.duotech.mydoc` в App Store Connect. В Expo нужно подключить существующий проект DuoTech или привязать проект через `eas init`, затем запустить из `apps/mobile`:

```bash
eas build --platform ios --profile jury-testflight
eas submit --platform ios --profile jury-testflight --latest
```

После обработки сборки назначьте её внутренней группе TestFlight и пришлите результат установки. Для закрытого пилота согласуйте отдельный HTTPS-шлюз MyDoc и используйте профиль `staging-testflight` с отдельным идентификатором. Статус реальной записи и ограничения авторизации описаны в отчёте. [Приёмка MyDoc](production/PILOT_ACCEPTANCE_REPORT.md)

## Резерв и откат

Прежний установочный файл остаётся в релизе V3. При сбое публикации владелец может вернуть последний успешный деплой `883876c` в Railway через **Deployments → Rollback**. Миграции этой версии добавляют поля сессий и маркер среды. Для отката приложения их удалять не требуется. [Резервный APK](https://github.com/sayanjihoo/DuoHealth/releases/tag/android-preview-0.1.0-v3) · [Резервный исходный код](https://github.com/sayanjihoo/DuoHealth/tree/883876ca25dc1d1ed2fcfe823dc91d2810b40df0)
