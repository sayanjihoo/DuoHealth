# Релизы DuoHealth

| Контур | Ревизия и распространение |
| --- | --- |
| Jury | `c9dcb12bf1ab20c775ca74c1227d13b0e9435e6d` — исходники, `main`, тег и публичный Gateway. [Релиз](https://github.com/sayanjihoo/DuoHealth/releases/tag/jury-mvp-0.1.0) · [Страница жюри](https://mydocgateway-production.up.railway.app/jury/) |
| Pilot | `pilot-candidate-0.1.0-final` — кандидат на закрытую приёмку. Последнее изменение кода шлюза `4c00e5b7cd5abda8cdd1030521cb0ea2b0d69fe0`. Развёртывание ожидает согласованную среду. [Критерии и ограничения](FINAL_RELEASE_REPORT.md) |
| Резерв конкурса | `883876ca25dc1d1ed2fcfe823dc91d2810b40df0`. APK и инструкции V3 сохранены. [V3](https://github.com/sayanjihoo/DuoHealth/releases/tag/android-preview-0.1.0-v3) |

- Android Jury, версия 0.1.0, `kz.duotech.mydoc`, ARM64, Android 7 или новее. [APK](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm64.apk) · [AAB](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-arm64.aab) · [SHA-256 AAB](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-Android-jury-AAB.sha256)
- iPhone Jury, Expo Go с SDK 58. [Страница запуска и QR](https://mydocgateway-production.up.railway.app/jury/) · [Expo Go](exps://mydocgateway-production.up.railway.app/expo-go-ios/manifest.json)
- Пилотный Android и TestFlight ожидают закрытый HTTPS Gateway и подписи владельца. [Инструкция и протокол проверки на телефонах](INSTALLATION_GUIDE.md)
- Обновлённая презентация со ссылками на проверенные сборки и подтверждением MyDoc. [PDF для жюри](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-jury-presentation.pdf)
- Исходники вместе с доказательствами и проверками. [Jury ZIP](https://github.com/sayanjihoo/DuoHealth/releases/download/jury-mvp-0.1.0/DuoHealth-jury-source.zip) · [Пилотный кандидат](https://github.com/sayanjihoo/DuoHealth/releases/tag/pilot-candidate-0.1.0-final)

Конкурсный AAB собран утилитами Android Build Tools и Bundletool из опубликованного APK. Проверка универсального APK из AAB подтвердила неизменность DEX, нативных библиотек и Hermes. AAB подписан конкурсным ключом. Для Google Play понадобится сборка из исходников и управляемый владельцем ключ загрузки.

Адреса обоих контуров, статусы и суммы перечислены в [RELEASE_MANIFEST.json](RELEASE_MANIFEST.json).
