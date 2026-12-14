import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

export async function serveExpoGoIos(
  app: FastifyInstance,
  directory: string,
  publicUrl: string,
): Promise<void> {
  const root = resolve(directory);
  const preview = "lab-chat-preview.json";
  // android.json: the same export for Expo Go on Android (live stand, Dockerfile.live).
  const manifests = new Set(
    ["manifest.json", preview, "android.json"].map((name) => resolve(root, name)),
  );

  await app.register(fastifyStatic, {
    root,
    prefix: "/expo-go-ios/",
    decorateReply: false,
    index: false,
    wildcard: false,
    cacheControl: false,
    setHeaders(reply, path) {
      if (manifests.has(path)) {
        reply.header("expo-protocol-version", "0");
        reply.header("expo-sfv-version", "0");
        reply.header("cache-control", "no-cache");
      }
    },
  });

  if (existsSync(resolve(root, "android.json"))) {
    // Live stand: one page to open the app in Expo Go on either platform, from the phone itself.
    const host = new URL(publicUrl).host.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    app.get("/install", { schema: { hide: true } }, (_request, reply) =>
      reply.type("text/html; charset=utf-8").send(`<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>DuoHealth — открыть на телефоне</title>
<style>
  body{font:1.05rem/1.55 system-ui,sans-serif;background:#f2f5f6;color:#13242c;margin:0}
  main{max-width:34rem;margin:2rem auto;padding:1.25rem}
  a.b{display:block;background:#1d6a86;border-radius:.75rem;color:white;font-weight:700;
  padding:.9rem 1rem;margin:.6rem 0;text-decoration:none;text-align:center}
</style>
<main><h1>DuoHealth · клиника MD</h1>
<p>Данные — из МИС MyDoc. Установите Expo Go (App Store или Google Play), затем нажмите:</p>
<a class="b" href="exps://${host}/expo-go-ios/manifest.json">Открыть на iPhone</a>
<a class="b" href="exps://${host}/expo-go-ios/android.json">Открыть на Android</a>
<p>Запасной путь на любом телефоне — <a href="/">веб-версия</a>.</p>
</main></html>`),
    );
  }

  if (existsSync(resolve(root, preview))) {
    const host = new URL(publicUrl).host.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    app.get("/expo-go-ios/lab-chat-preview", { schema: { hide: true } }, (_request, reply) =>
      reply.type("text/html; charset=utf-8").send(`<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>DuoHealth — чат анализов на iPhone</title>
<style>
  body{font:1rem/1.55 system-ui,sans-serif;background:#f2f5f6;color:#13242c;margin:0}
  main{max-width:34rem;margin:3rem auto;padding:1.5rem}
  h1{line-height:1.17} a{display:inline-block;background:#1d6a86;border-radius:.75rem;color:white;
  font-weight:700;padding:.8rem 1rem;text-decoration:none}
</style>
<main><h1>Обсудить анализ на iPhone</h1>
<p>Предпросмотр DuoHealth. Чат разбирает учебные бланки и показывает, когда в ответе участвовала модель.</p>
<p><a href="exps://${host}/expo-go-ios/${preview}">Открыть в Expo Go</a></p>
<p>Войдите как «Серикова Динара». Откройте «Медкарта → Анализы → Пояснить анализ», выберите «Общий анализ крови» и нажмите «Обсудить анализ».</p>
</main></html>`),
    );
  }
}
