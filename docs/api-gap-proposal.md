# Предложение: недостающие методы API MyDoc

ТЗ п. 9 допускает расширение API после анализа документации. Ниже — методы, без которых часть ТЗ
не закрывается существующими 30 методами `api.my-doc.kz`. Всё это уже работает в приложении на
демо-провайдере: мок отвечает по этим контрактам под префиксом `/x-proposed`, в ответах есть
`"demo": true`, а в интерфейсе — пометка «Демо». Как только MyDoc добавит метод, клиника
переключается с `demo` на `live` в реестре шлюза, **без выпуска приложения**.

Общие правила — как у существующего API: обёртка `{IsSuccess, Error, Data, Pagination}`, заголовок
`Authorization: <токен подписчика>`, время UTC+5 без суффикса, лимит 1 запрос / 2 с.

## 1. Вход и права (ТЗ 2.1–2.4, 3.2)

| Метод | Тело / параметры | Ответ | Зачем |
| --- | --- | --- | --- |
| `POST /auth/patient/check` | `phone` (цифры, `77001234567`), `password` | `{patient_ids: [{branch_id, patient_id}], iin}` или ошибка | Вход пациента паролем из WhatsApp; ИИН нужен для поиска карточек во всех клиниках |
| `POST /auth/otp/send` | `phone`, `purpose: doctor_login` | `{sent: true, resend_after_sec}` | Код в WhatsApp через действующую интеграцию Green API |
| `POST /auth/otp/verify` | `phone`, `code` | `{user_id}` или ошибка; не больше 5 попыток | Вход врача по коду |
| `POST /auth/user/check` | `phone`, `password` | `{user_id}` | Вход врача по паролю от главного управляющего |
| `GET /users/{id}/permissions` | — | `{branch_ids, functions: [schedule.read, patients.read, protocols.write, appointments.status]}` | Филиалы и функции врача: в `/users` нет телефона и прав |

## 2. Протоколы и приём (ТЗ 5.6–5.9)

| Метод | Тело / параметры | Ответ |
| --- | --- | --- |
| `GET /protocol-templates` | `branch_id`, `user_id` (шаблоны врача) | `[{id, name, kind}]` |
| `GET /protocol-templates/{id}` | — | `{id, name, kind, sections: [{id, title, fields: [{id, label, type, required, options, default, hint, unit}]}]}` |
| `GET /protocols/{journal_id}` | — | сохранённый протокол или `null` |
| `PUT /protocols/{journal_id}` | `template_id`, `author_id`, `values`, `status: draft\|final` | протокол; итоговый появляется в `/patientseeing` |
| `PUT /appointments/{id}/status` | `status` (1 ожидание, 2 пришёл, 3 не пришёл, 4 подтвердил), `author_id` | `{id, status}` — `PATCH /appointments` статус не меняет |

Типы полей шаблона: `text`, `textarea`, `number`, `select`, `multiselect`, `checkbox`, `date`.
Сохранение идемпотентно по `journal_id`: повтор заменяет протокол этого приёма.

## 3. Документы, анализы, медиа, бонусы (ТЗ 4.6–4.9, 6)

| Метод | Ответ |
| --- | --- |
| `GET /patients/{id}/documents` | `[{id, journal_id, branch_id, title, kind, date, file_url, mime, signed}]` |
| `GET /patients/{id}/lab-results` | `[{id, journal_id, branch_id, title, date, status: ready\|pending, items: [{name, value, unit, reference}], file_url}]` |
| `GET /patients/{id}/media` | `[{id, journal_id, branch_id, title, kind: image\|video, date, file_url, mime}]` |
| `GET /patients/{id}/bonuses` | `{balance, currency, rules, history: [{date, amount, reason}]}` |

`file_url` — **подписанная ссылка с коротким сроком** (например, 10 минут) на файл в хранилище MyDoc:
приложение и шлюз файлы не хранят (ТЗ 6). `journal_id` привязывает файл к приёму; без него файл
показывается во вкладке «Документы».

### Документы врача (ТЗ 5.10)

| Метод | Тело | Ответ |
| --- | --- | --- |
| `GET /users/{id}/signature` | — | `{user_id, signature_url, stamp_url, mime: "image/png"}` — подпись врача и печать клиники, загруженные в МИС; `null`, если не загружены |
| `GET /appointments/{journal_id}/documents` | — | `[{id, journal_id, patient_id, branch_id, author_id, template_id, title, kind, values, status: draft\|signed, created_at, updated_at, signed_at, file_url, mime}]` |
| `POST /appointments/{journal_id}/documents` | `template_id` (шаблон вида `certificate`), `author_id`, `values`, `status: draft\|signed`, `client_ref` | документ; повтор с тем же `client_ref` возвращает уже созданный |
| `PUT /documents/{id}` | `author_id`, `values`, `status` | документ; только автор и только черновик — подписанный не меняется |

Подпись (`status: signed`) ставит на документ PNG подписи и печати и делает его видимым пациенту в
`GET /patients/{id}/documents`; черновик пациенту не виден. Документ выдаёт только врач приёма.
Значения проверяются по полям шаблона, как у протоколов (для подписи — все обязательные).

## 4. Онлайн-оплата (ТЗ 4.10, 7)

| Метод | Тело | Ответ |
| --- | --- | --- |
| `POST /payments/online` | `record_id`, `provider: kaspi\|webkassa`, `return_url`, `idempotency_key` | `{payment_url, expires_at}` — страница оплаты действующей интеграции |
| `GET /payments/online/{id}` | — | `{status: pending\|paid\|failed\|refunded}`; статус в `/journalpayments` — источник истины |

Свою платёжную систему и реквизиты приложение не хранит.

## 5. События (ТЗ 8.2, 9.2)

Сейчас шлюз опрашивает `/journaldatalog` раз в 20 с на клинику (≈ 3 запроса в минуту из бюджета 30).
Для пилота с большим числом клиник лучше **вебхук**:
`POST <url шлюза>/mydoc/webhook` с подписью HMAC и телом как у записи `/journaldatalog`
(`operation_type` 14/15/16, `jr_id`, `data`), плюс события «готов результат анализа» и «загружен
документ» — для push «Готовы результаты».

## 6. Лимит

1 запрос / 2 с на токен подписчика хватает для демо и небольшой клиники (расчёт — в
`docs/api-usage.md`). Для пилота просим отдельный лимит для мобильного шлюза или пакетные методы:
`GET /patients?ids=1,2,3` (имена пациентов в расписании врача одним запросом вместо N).
