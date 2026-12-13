# DuoHealth / MyDoc Mobile — финальная сдача

**DuoTech · Саян Нурланов и Адиль Курманбек · MedTech Hackathon 2026**

Откройте страницу жюри, затем выберите Android, iPhone или веб. QR-коды ведут на те же адреса. Конкурсный стенд и приведённые аккаунты используют вымышленные данные.

## Ссылки для формы

| Поле | Ссылка |
| --- | --- |
| Продукт и демо-аккаунты | [Страница жюри](https://mydocgateway-production.up.railway.app/jury/) |
| Публичный репозиторий | [sayanjihoo/DuoHealth](https://github.com/sayanjihoo/DuoHealth) |
| Веб-приложение | [Открыть в браузере](https://mydocgateway-production.up.railway.app/) |
| Android 7+, ARM32 и ARM64 | [Подписанный ARM Universal APK, 26,4 МБ](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm-universal.apk) · [SHA-256](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm-universal.sha256) |
| iPhone | [Страница запуска Expo Go SDK 58 и QR](https://mydocgateway-production.up.railway.app/jury/#try) · [Открыть в Expo Go](exps://mydocgateway-production.up.railway.app/expo-go-ios/manifest.json) |
| Презентация | [Итоговый PDF](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Final-Presentation.pdf) |
| Финальный комплект | [ZIP с APK, PDF, QR, исходниками и доказательствами](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Final-Submission.zip) · [SHA-256](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Final-Submission.sha256) |
| Резерв Android | [ARM64](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm64.apk) · [x86 и x86_64](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-universal.apk) |

## QR-коды и три минуты на проверку

- [QR страницы жюри](docs/demo/qr-jury.png) · [QR Android](docs/demo/qr-android.png) · [QR iPhone / Expo Go](docs/demo/expo-go-qr.png).
- Сначала откройте гостевой каталог. Затем нажмите кнопку тестового аккаунта в форме входа. Пациент **Серикова Динара** — `+7 700 000 00 01`. Врач **Нурланов Ерлан** — `+7 700 000 01 02`. Публичный демо-пароль для обеих ролей — `demo1234`.
- Пациент выбирает клинику, филиал, услугу, врача и время, затем подтверждает запись. Врач открывает тот же приём в расписании и публикует демо-протокол. Пациент видит итог в истории. [Показ на три минуты и точный лист ожидания](docs/demo-script.md) · [Инструкция установки](docs/INSTALL.md).

## Доказательства и статус

[Актуальная матрица официального ТЗ](JURY_REQUIREMENTS_MATRIX.md) · [Резюме для заказчика](CUSTOMER_ACCEPTANCE_SUMMARY.md) · [Обезличенный отчёт по контрольной записи](docs/audit/MYDOC_CONTROL_BOOKING_EVIDENCE.md)

| Область | Результат |
| --- | --- |
| Подтверждено на устройствах | Владелец сообщил, что проблемы совместимости Android устранены и приложение работает на телефонах. Полный Android-чек-лист и новые результаты по конкретным моделям не переданы. Физический iPhone — 32/32 PASS по отчёту команды. [Приёмка устройств](docs/audit/MOBILE_ACCEPTANCE.md) |
| Проверено в CI | Подписанный ARM Universal APK установился и отобразил стартовый экран через Native Bridge при выборе `armeabi-v7a` и `arm64-v8a`. Отдельный APK прошёл запуск на x86 и x86_64. [ARM CI](https://github.com/sayanjihoo/DuoHealth/actions/runs/49132236488) · [Технический отчёт](docs/production/FINAL_RELEASE_REPORT.md) |
| Работает на демонстрационных данных | Гостевой каталог, роли пациента и врача, подтверждение записи, история, протокол, лист ожидания и учебные сценарии. У жюри два синтетических каталога клиник. |
| Подтверждено в тестовом MyDoc | Чтение MD и MD‑2. Один ранее согласованный `POST /appointments` принят, повторное чтение `/journal` подтвердило одну совпадающую запись. [Приёмка и обезличенное доказательство](docs/production/PILOT_ACCEPTANCE_REPORT.md) |
| Закрытый пилот | `PILOT_CANDIDATE_BLOCKED`. Нужны настольная сверка оператором MyDoc, согласование авторизации и прав, инфраструктура и обработка данных, проверка безопасности и формальная приёмка закрытого сценария. [План и владельцы действий](docs/production/CUSTOMER_PILOT_APPROVAL.md) |

Конкурсный тег `jury-mvp-0.1.0` и исходники приложения закреплены за `c9dcb12bf1ab20c775ca74c1227d13b0e9435e6d`. Финальная документация и страница жюри уточняют установку и результаты. [Ревизии, резерв и артефакты](docs/audit/RELEASE_INFO.md) · [Проверка публичного комплекта](docs/audit/SUBMISSION_PRIVACY.md)

## Дополнение DuoHealth Infinity

[Проверенный отдельный веб-предпросмотр](https://github.com/sayanjihoo/DuoHealth/releases/tag/infinity-web-preview-0.1.0) для синтетического окружения, слайды, снимки экрана и инструкция запуска. [Отчёт с доказательствами](AI_FINAL_REPORT.md) · [Инструкция Infinity](docs/demo/INFINITY_PREVIEW.md). Для Android и Expo Go используйте конкурсные ссылки из таблицы выше.

## Описание проекта для формы · Русский

DuoHealth / MyDoc Mobile помогает пациентам записываться в клиники MyDoc и получать результаты приёма, а врачам — вести расписание, приёмы и протоколы. Каталог доступен без регистрации, интерфейс работает на русском и казахском. Точный лист ожидания предлагает освободившееся время по заданным условиям пациента, а «Живой талон» показывает время, врача и адрес визита. Публичное демо использует вымышленные данные. В тестовом MyDoc одна согласованная запись принята и подтверждена чтением журнала.

## Жоба сипаттамасы · Қазақша

DuoHealth / MyDoc Mobile пациенттерге MyDoc клиникаларына жазылуға және қабылдау қорытындыларын көруге, ал дәрігерлерге жұмыс кестесін, қабылдаулар мен хаттамаларды жүргізуге көмектеседі. Каталогты тіркелмей ашуға болады, интерфейс қазақ және орыс тілдерінде жұмыс істейді. Нақты күту тізімі пациенттің талаптарына сай босаған уақытты ұсынады, ал «Тірі талон» қабылдау уақытын, дәрігерді және мекенжайды көрсетеді. Ашық демода ойдан құрастырылған деректер қолданылады. MyDoc сынақ ортасында келісілген бір жазылу қабылданып, журнал арқылы расталды.
