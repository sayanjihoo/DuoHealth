import { existsSync } from "node:fs";
import { resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { AppError } from "@mydoc/shared";

/**
 * Serves an Expo web export from the gateway itself (EXPO_PUBLIC_API_URL=same-origin), so the
 * web app needs no CORS. Unknown GET paths get index.html: Expo Router is a single-page app.
 * Returns false when the directory has no index.html.
 */
export async function serveWebApp(app: FastifyInstance, dir: string): Promise<boolean> {
  const root = resolve(dir);
  if (!existsSync(resolve(root, "index.html"))) return false;
  await app.register(fastifyStatic, { root, prefix: "/", wildcard: false, index: false });
  app.get("/*", { schema: { hide: true } }, (req, reply) => {
    const path = req.url.split("?")[0] ?? "/";
    if (path.startsWith("/v1/") || path.startsWith("/docs") || path.startsWith("/expo-go-ios/")) {
      return reply.code(404).send(new AppError("NOT_FOUND").toBody());
    }
    return reply.type("text/html; charset=utf-8").sendFile("index.html");
  });
  return true;
}
