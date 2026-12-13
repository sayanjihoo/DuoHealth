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

## Настроить модель для показа

Из архива веб-приложение запускается в локальном режиме без модели. Чтобы использовать существующий локальный Qwen2.5 через llama.cpp на Linux, установите CMake, Ninja, компилятор C++ и curl, затем один раз подготовьте среду:

```bash
bash scripts/setup-infinity-model.sh "$PWD/.infinity-model"
LAB_PREVIEW_BINARY="$PWD/.infinity-model/llama-server" \
LAB_PREVIEW_WEIGHTS="$PWD/.infinity-model/weights.gguf" \
  node scripts/start-infinity-preview.mjs
```

Веса скачиваются отдельно и сверяются по SHA‑256. [Список утверждённых фраз](../../packages/shared/src/infinityIntent.ts) доступен в исходниках. Если у оператора уже настроен провайдер OpenAI, вместо локальных путей он может передать `ASSISTANT_OPENAI_API_KEY` и `ASSISTANT_OPENAI_MODEL` через окружение Gateway. Ключ в приложение и архив не попадает. Используйте кнопку с утверждённым примером в помощнике и проверьте метку режима. Для показа разогрейте модель одним синтетическим запросом до начала отсчёта.

## Сборка из исходников и выключение

```bash
EXPO_PUBLIC_API_URL=same-origin EXPO_PUBLIC_INFINITY_PREVIEW=1 \
  pnpm --filter @mydoc/mobile exec expo export --platform web --output-dir "$PWD/web"
node scripts/start-infinity-preview.mjs "$PWD/web"
```

Для отключения Infinity соберите с `EXPO_PUBLIC_INFINITY_PREVIEW=0` или без переменной. Просмотр без этого флага использует прежний помощник. Конкурсные артефакты можно продолжать скачивать с тега [jury-mvp-0.1.0](https://github.com/sayanjihoo/DuoHealth/releases/tag/jury-mvp-0.1.0). Веб-предпросмотр выпускается отдельно.

[30-секундный сценарий и слайды](infinity.html) · [Отчёт Infinity](../../AI_FINAL_REPORT.md)
