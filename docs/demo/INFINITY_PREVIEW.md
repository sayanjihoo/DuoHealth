# DuoHealth Infinity · запуск отдельного веб-предпросмотра

Для используемого в конкурсе приложения откройте [стабильную страницу жюри](https://mydocgateway-production.up.railway.app/jury/). ARM Universal APK, Expo Go и существующий Gateway указаны в [комплекте сдачи](../../FINAL_SUBMISSION.md).

## Запуск из пакета Infinity

1. Распакуйте архив. Нужен Node.js 22.12+ и pnpm 10.28.0.
2. Из корня архива выполните:

```bash
pnpm install --frozen-lockfile
node scripts/start-infinity-preview.mjs
```

3. Откройте `http://127.0.0.1:8080/jury/` или `http://127.0.0.1:8080/`. Войдите через демо-кнопку «Серикова Динара», нажмите «Подобрать время». Используйте только вымышленные запросы. Другой порт можно задать через `INFINITY_PREVIEW_PORT`.

Приложение запускает штатный синтетический Gateway на loopback. Приватные конфиги из окружения не передаются. Демо-доступ и техническое состояние хранятся в памяти и сбрасываются при остановке процесса.

## Сборка из исходников и выключение

```bash
EXPO_PUBLIC_API_URL=same-origin EXPO_PUBLIC_INFINITY_PREVIEW=1 \
  pnpm --filter @mydoc/mobile exec expo export --platform web --output-dir "$PWD/web"
node scripts/start-infinity-preview.mjs "$PWD/web"
```

Для отключения Infinity соберите с `EXPO_PUBLIC_INFINITY_PREVIEW=0` или без переменной. Просмотр без этого флага использует прежний помощник. Конкурсные артефакты можно продолжать скачивать с тега [jury-mvp-0.1.0](https://github.com/sayanjihoo/DuoHealth/releases/tag/jury-mvp-0.1.0). Веб-предпросмотр выпускается отдельно.

[30-секундный сценарий и слайды](infinity.html) · [Отчёт Infinity](../../AI_FINAL_REPORT.md)
