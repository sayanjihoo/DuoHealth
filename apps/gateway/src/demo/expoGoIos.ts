import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { resolve } from "node:path";

export async function serveExpoGoIos(app: FastifyInstance, directory: string): Promise<void> {
  const root = resolve(directory);
  const manifest = resolve(root, "manifest.json");

  await app.register(fastifyStatic, {
    root,
    prefix: "/expo-go-ios/",
    decorateReply: false,
    index: false,
    wildcard: false,
    cacheControl: false,
    setHeaders(response, path) {
      if (path === manifest) {
        response.setHeader("expo-protocol-version", "0");
        response.setHeader("expo-sfv-version", "0");
        response.setHeader("cache-control", "no-cache");
      }
    },
  });
}
