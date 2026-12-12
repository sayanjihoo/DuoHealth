# Сторонние компоненты

Прямые зависимости всех пакетов монорепозитория и их лицензии (Положение, п. 5.6).
Файл генерируется командой `node scripts/third-party.mjs`; разрешены только MIT, Apache-2.0, BSD, ISC, 0BSD и OFL-1.1 (шрифт).

| Пакет | Версия | Лицензия | Тип | Где используется |
| --- | --- | --- | --- | --- |
| @eslint/js | 9.39.5 | MIT | dev | mydoc-mobile |
| @expo-google-fonts/golos-text | 0.4.2 | MIT AND OFL-1.1 | runtime | @mydoc/mobile |
| @expo/vector-icons | 15.1.1 | MIT | runtime | @mydoc/mobile |
| @fastify/cors | 11.4.3 | MIT | runtime | @mydoc/gateway |
| @fastify/rate-limit | 11.3.0 | MIT | runtime | @mydoc/gateway |
| @fastify/static | 10.1.12 | MIT | runtime | @mydoc/gateway |
| @fastify/swagger | 9.9.6 | MIT | runtime | @mydoc/gateway |
| @fastify/swagger-ui | 6.1.5 | MIT | runtime | @mydoc/gateway |
| @hookform/resolvers | 7.0.13 | MIT | runtime | @mydoc/mobile |
| @node-rs/argon2 | 2.2.2 | MIT | runtime | @mydoc/gateway |
| @tanstack/react-query | 5.108.7 | MIT | runtime | @mydoc/mobile |
| @types/node | 22.20.7 | MIT | dev | mydoc-mobile |
| @types/pg | 8.23.1 | MIT | dev | @mydoc/gateway |
| @types/react | 19.3.3 | MIT | dev | @mydoc/mobile |
| bottleneck | 2.19.5 | MIT | runtime | @mydoc/mydoc-client |
| eslint | 9.39.5 | MIT | dev | mydoc-mobile |
| expo | 58.1.2 | MIT | runtime | @mydoc/mobile |
| expo-constants | 58.0.16 | MIT | runtime | @mydoc/mobile |
| expo-dev-client | 58.0.22 | MIT | runtime | @mydoc/mobile |
| expo-font | 58.0.12 | MIT | runtime | @mydoc/mobile |
| expo-linking | 58.0.17 | MIT | runtime | @mydoc/mobile |
| expo-localization | 58.0.5 | MIT | runtime | @mydoc/mobile |
| expo-network | 58.0.6 | MIT | runtime | @mydoc/mobile |
| expo-notifications | 58.1.11 | MIT | runtime | @mydoc/mobile |
| expo-router | 58.0.35 | MIT | runtime | @mydoc/mobile |
| expo-secure-store | 58.0.4 | MIT | runtime | @mydoc/mobile |
| expo-server-sdk | 8.0.0 | MIT | runtime | @mydoc/gateway |
| expo-splash-screen | 58.0.15 | MIT | runtime | @mydoc/mobile |
| expo-status-bar | 58.0.6 | MIT | runtime | @mydoc/mobile |
| expo-system-ui | 58.0.7 | MIT | runtime | @mydoc/mobile |
| fastify | 5.12.8 | MIT | runtime | @mydoc/gateway, @mydoc/mock-mydoc |
| fastify-type-provider-zod | 7.0.0 | MIT | runtime | @mydoc/gateway |
| globals | 16.5.0 | MIT | dev | mydoc-mobile |
| i18next | 27.2.11 | MIT | runtime | @mydoc/mobile |
| jose | 6.3.1 | MIT | runtime | @mydoc/gateway |
| pg | 8.23.1 | MIT | runtime | @mydoc/gateway |
| prettier | 3.10.2 | MIT | dev | mydoc-mobile |
| react | 19.3.0 | MIT | runtime | @mydoc/mobile |
| react-dom | 19.3.0 | MIT | runtime | @mydoc/mobile |
| react-hook-form | 7.93.0 | MIT | runtime | @mydoc/mobile |
| react-i18next | 18.0.3 | MIT | runtime | @mydoc/mobile |
| react-native | 0.88.2 | MIT | runtime | @mydoc/mobile |
| react-native-safe-area-context | 5.11.1 | MIT | runtime | @mydoc/mobile |
| react-native-screens | 4.31.0 | MIT | runtime | @mydoc/mobile |
| react-native-web | 0.21.4 | MIT | runtime | @mydoc/mobile |
| tsx | 4.23.15 | MIT | runtime | mydoc-mobile, @mydoc/gateway, @mydoc/mock-mydoc |
| typescript | 6.0.3 | Apache-2.0 | dev | mydoc-mobile, @mydoc/mobile |
| typescript-eslint | 8.75.0 | MIT | dev | mydoc-mobile |
| vitest | 5.1.2 | MIT | dev | mydoc-mobile |
| zod | 4.6.7 | MIT | runtime | @mydoc/gateway, @mydoc/mydoc-client, @mydoc/shared |
| zustand | 5.1.0 | MIT | runtime | @mydoc/mobile |

Шрифт Golos Text (Paratype) — SIL Open Font License 1.1, подключён через `@expo-google-fonts/golos-text`.

Демо-образ шлюза также включает [Qwen2.5-0.5B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF) (Apache-2.0) и [llama.cpp b7437](https://github.com/ggml-org/llama.cpp/tree/b7437) (MIT). Версии и контрольные суммы закреплены в `Dockerfile`. Тексты лицензий поставляются вместе с компонентами. Веса Qwen повторно квантуются при сборке с общим тензором входа и выхода.
