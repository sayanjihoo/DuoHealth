# MyDoc Mobile

Единое мобильное приложение MyDoc для iOS и Android: пациенты и врачи нескольких клиник работают с действующей МИС MyDoc через её существующий API. Новая клиника подключается без выпуска приложения. Проект команды **DuoTech** для MedTech Hackathon 2026.

> 🚧 Идёт разработка (Фаза 0). Полный README — к сдаче 13 декабря.

- Бриф проекта для разработчиков и ИИ-агентов: [`AGENTS.md`](AGENTS.md)
- Покрытие ТЗ: [`docs/tz-coverage.md`](docs/tz-coverage.md)
- Вопросы и решения: [`docs/questions.md`](docs/questions.md)

## Быстрый старт

```bash
corepack enable        # или npm i -g pnpm@10
pnpm install
cp .env.example .env
pnpm dev               # мок MyDoc на :4010 и шлюз на :8080 (без Docker)
pnpm test
```
