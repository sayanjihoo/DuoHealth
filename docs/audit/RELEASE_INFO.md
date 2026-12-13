# Замороженный конкурсный релиз DuoHealth

Дата приёмки — 13 декабря 2026 года. [Финальный комплект](../../FINAL_SUBMISSION.md). Тег `jury-mvp-0.1.0` и исходники APK закреплены за `c9dcb12bf1ab20c775ca74c1227d13b0e9435e6d`. Финальная ревизия GitHub и развёртывания содержит страницу жюри и материалы сдачи. Код приложения и серверная логика совпадают с конкурсной ревизией. Хэши JS и ресурсов Expo Go сверяются при проверке публикации. Конкурсный Gateway использует вымышленные данные.

| Артефакт | Проверенный источник |
| --- | --- |
| Android 0.1.0, Android 7+, ARM32 и ARM64 | [ARM Universal APK](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm-universal.apk) · [SHA‑256](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm-universal.sha256) |
| Android, четыре ABI | [APK с x86 и x86_64](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-universal.apk) · [SHA‑256](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-universal.sha256) |
| Android, резерв ARM64 | [APK](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm64.apk) · [SHA‑256](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-jury-SHA256SUMS.txt) |
| Android App Bundle конкурсной сборки | [AAB](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm64.aab) · [SHA‑256](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-AAB.sha256) |
| Expo Go SDK 58 | [Страница запуска и QR](https://mydocgateway-production.up.railway.app/jury/) · [Основной манифест](https://mydocgateway-production.up.railway.app/expo-go-ios/manifest.json) · [Учебный предпросмотр](https://mydocgateway-production.up.railway.app/expo-go-ios/lab-chat-preview) |
| Gateway и материалы | [Демо](https://mydocgateway-production.up.railway.app/) · [Готовность](https://mydocgateway-production.up.railway.app/ready) · [PDF жюри](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Final-Presentation.pdf) · [Конкурсные исходники](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-jury-source.zip) |

Резервный APK ARM64 содержит мобильный бандл `c9dcb12` и проверенную нативную основу V3 `883876ca25dc1d1ed2fcfe823dc91d2810b40df0`. APK проверен по SHA‑256 `d2fbc506e2c4e10f08b8cecacdd0d5197c9d59db5c6b3bdc6a1c0075fe6e301c` и схемам Android v2 и v3. Для обоих манифестов Expo Go проверено по 49 файлов. Публичный AAB был собран из опубликованного APK и подписан конкурсным ключом. Сборка непосредственно из исходников и подпись владельца относятся к отдельной подготовке магазина.

## Подпись сборки из исходников

Gradle собрал `:app:bundleRelease` из `c9dcb12` с Android SDK 37.0. Файл `DuoHealth-Android-jury-from-source-unsigned.aab` поддерживает `arm64-v8a`, `armeabi-v7a`, `x86` и `x86_64`. SHA‑256 `99080cfd3e80fad072fa7fb5e6a9e1ed3d5d0299e9ce095104922cbdc6dea9ea`. Bundletool проверил AAB и собрал универсальный APK для проверки структуры и подписи. В этой конфигурации Gateway обслуживает конкурсные данные. Для закрытого пилота владелец собирает профиль `staging` с согласованным HTTPS-адресом. [Артефакт CI до 16 декабря](https://github.com/sayanjihoo/DuoHealth/actions/runs/49112773538/artifacts/16676213177) · [Журнал сборки](https://github.com/sayanjihoo/DuoHealth/actions/runs/49112773538)

Владелец сверяет идентификатор `kz.duotech.mydoc`, номер версии и адрес Gateway с карточкой приложения, затем подписывает файл своим ключом загрузки. `jarsigner` запросит пароль интерактивно.

```bash
jarsigner -keystore upload-keystore.jks -signedjar DuoHealth-Android-owner.aab \
  DuoHealth-Android-jury-from-source-unsigned.aab upload-key-alias
jarsigner -verify DuoHealth-Android-owner.aab
```

## Закрытый пилот и резерв

- Код инженерного кандидата `4c00e5b7cd5abda8cdd1030521cb0ea2b0d69fe0`. Срез передачи с тем же кодом и прежними отчётами `b333f415ba7fb0c046f5fa7e74abf9e9856b194d`. Статус `PILOT_CANDIDATE_BLOCKED`. [Условия согласования пилота](../production/CUSTOMER_PILOT_APPROVAL.md) · [Доказательства MyDoc](../production/PILOT_ACCEPTANCE_REPORT.md)
- Резерв V3 закреплён за `883876ca25dc1d1ed2fcfe823dc91d2810b40df0`. SHA‑256 APK `60ed4cbcc89b2a8c23537b5e3df1455adefe926163752df6c7e4b3f864ceb702`. Сертификат совпадает с текущим конкурсным APK. Для отката Gateway владелец выбирает деплой этой ревизии в Railway. [Резервный APK](https://github.com/sayanjihoo/DuoHealth/releases/download/android-preview-0.1.0-v3/DuoHealth-Android-0.1.0-v3-arm64.apk) · [Откат](../INSTALL.md#резерв-и-откат)
- Команда сообщила о 32/32 проверках на физическом iPhone и успешном запуске прежнего APK на Vivo Y03 и POCO. Владелец подтвердил работу ARM Universal на Android. Полная ведомость повторных проходов по моделям ожидается. [Матрица устройств](MOBILE_ACCEPTANCE.md)
