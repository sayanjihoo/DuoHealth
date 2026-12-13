# Приёмка Android и iPhone

Конкурсное приложение из `c9dcb12bf1ab20c775ca74c1227d13b0e9435e6d`. Проверки используют вымышленные данные. [Страница жюри](https://mydocgateway-production.up.railway.app/jury/) · [Universal APK](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-universal.apk) · [Резервный ARM64](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm64.apk)

## Матрица устройств

| Устройство или среда | Что проверили | Результат | Следующая проверка |
| --- | --- | --- | --- |
| Физический iPhone | Прежний конкурсный запуск через Expo Go | Команда сообщила 32/32 PASS | Сохранена прежняя ссылка запуска |
| Физический Vivo Y03 | Опубликованный Android ARM64 | По отчёту команды приложение работает | Universal APK пока не проверен |
| Физический POCO, модель не указана | Опубликованный Android ARM64 | По отчёту команды приложение работает | Universal APK пока не проверен |
| Физический Samsung Galaxy A13 | Опубликованный Android ARM64 | FAIL, установщик сообщает о несовместимости | Universal APK, номер модели и ABI ОС |
| Физический Honor, куплен в 2024 году | Опубликованный Android ARM64 | FAIL, установщик сообщает о несовместимости | Universal APK, номер модели и ABI ОС |
| 32-битный эмулятор Android 10, API 29, x86 | Опубликованный Universal APK по SHA‑256 | PASS, установка выбрала x86 и отобразила первый экран | Проверка относится к x86 |
| 64-битный эмулятор Android 15, API 35, x86_64 | Опубликованный Universal APK по SHA‑256 | PASS, установка выбрала x86_64 и отобразила первый экран | Проверка относится к x86_64 |
| Android 11, API 30, Native Bridge с выбором armeabi-v7a | Опубликованный Universal APK по SHA‑256 | Установка PASS, запуск FAIL. SoLoader избрал x86-путь при ARM-процессе | Требуется проверка нативного ARM32 |
| Android 15, API 35, Native Bridge с выбором arm64-v8a | Опубликованный Universal APK и контроль прежним ARM64 APK | Установка PASS. Новый процесс завершился с SIGSEGV в трансляторе, контрольный APK завершился ошибкой загрузки библиотеки | Требуется проверка нативного ARM64 |

Android-версии, точные коды моделей и ABI физических устройств, кроме названий выше, в отчёте команды не зафиксированы. [CI x86 и x86_64](https://github.com/sayanjihoo/DuoHealth/actions/runs/49126812459) · [Диагностика ARM Native Bridge](https://github.com/sayanjihoo/DuoHealth/actions/runs/49127843058)

## Причина и исправление

Прежний APK содержит только `arm64-v8a`. Установщик выбирает архитектуру из списка, который поддерживает Android на телефоне. 64-битный процессор сам по себе не доказывает поддержку 64-битных приложений. Если конкретный Galaxy A13 или Honor сообщает только `armeabi-v7a`, старый APK отклоняется из-за отсутствия совпадающего ABI. На конкретных телефонах это нужно сверить по `ro.product.cpu.abilist` и сообщению установщика. [Android NDK ABI](https://developer.android.com/ndk/guides/abis)

У обоих APK идентификатор `kz.duotech.mydoc`, versionCode 1, minSdkVersion 24 (Android 7), targetSdkVersion 36. Разрешения совпадают. В итоговом манифесте нет объявлений обязательных аппаратных функций через `uses-feature`. Новый APK подписан тем же конкурсным сертификатом, проходят схемы v2 и v3. [Исходная Gradle-сборка](https://github.com/sayanjihoo/DuoHealth/actions/runs/49112773538) · [SHA-256 Universal](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-universal.sha256)

Bundletool 1.18.3 собрал Universal APK из AAB, выпущенного Gradle из исходников `c9dcb12`. Expo 58.1.2, React Native 0.88.2, Expo Modules Core 58.2.1 и Hermes 260318099.0.5 из lock-файла. Встроенные ревизия, Hermes-бандл и 100 ELF-файлов сверены с исходным AAB. Для `armeabi-v7a`, `arm64-v8a`, `x86` и `x86_64` совпал набор из 25 библиотек. Проверены ELF-класс, архитектура и динамические зависимости, включая Hermes VM, React Native, JSI, Expo Modules Core, Worklets и Reanimated. Проверку 16-КиБ выравнивания 64-битных ELF и `zipalign` APK пакет прошёл. [Инвентарь ELF](android-universal-native.json)

## Повтор на Samsung Galaxy A13 и Honor

1. Скачайте Universal APK по прямой ссылке и подтвердите SHA-256. Установите файл, откройте приложение, проверьте гостевой каталог и один сценарий на демо-данных.
2. Запишите точный код модели, версию Android, итог установки и запуска. Если установщик снова откажет, запишите точный текст ошибки. С разрешения владельца и при наличии ADB соберите только следующие сведения.

```bash
adb shell getprop ro.product.model
adb shell getprop ro.build.version.release
adb shell getprop ro.product.cpu.abilist
adb shell getprop ro.product.cpu.abilist64
adb install -r DuoHealth-Android-jury-universal.apk
```

`INSTALL_FAILED_NO_MATCHING_ABIS` указывает на несовпадение ABI. `INSTALL_FAILED_UPDATE_INCOMPATIBLE` означает конфликт подписи с уже установленным пакетом. `INSTALL_FAILED_OLDER_SDK` показывает несоответствие минимальной версии Android. При отказе сохраняйте точный код для диагностики.

На iPhone используйте Expo Go SDK 58 и прежний QR. После обновления страницы хэши JS-бандлов и всех 49 ресурсов в обоих iOS-манифестах совпали с состоянием до обновления. Для повторных проверок на обеих платформах пройдите каталог без входа, запись и историю пациента, расписание врача, переключение языка и восстановление после потери сети. [Резерв V3](RELEASE_INFO.md#закрытый-пилот-и-резерв)
