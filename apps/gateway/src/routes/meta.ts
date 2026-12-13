import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { fullCapabilities } from "../clinics/registry";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { CapabilitiesResponseSchema, HealthResponseSchema } from "@mydoc/shared";
import type { GatewayDeps } from "../http/context";
import { isMyDocPaused } from "../lib/mydocPause";

const startedAt = Date.now();

export function registerMetaRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/health",
    {
      schema: {
        tags: ["meta"],
        summary: "Проверка работоспособности",
        response: { 200: HealthResponseSchema },
      },
    },
    async (_req, reply) => {
      const revision = process.env.RAILWAY_GIT_COMMIT_SHA;
      if (revision && /^[a-f0-9]{40}$/.test(revision))
        reply.header("x-duohealth-revision", revision);
      if (isMyDocPaused(deps.config.mydocPauseFile))
        reply.header("x-duohealth-mydoc-paused", "true");
      return {
        status: "ok" as const,
        version: deps.config.version,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        authProvider: deps.config.authProvider,
        storage: deps.storage.kind,
      };
    },
  );

  r.get(
    "/ready",
    {
      schema: {
        tags: ["meta"],
        summary: "Готовность шлюза и схемы хранилища",
        response: {
          200: z.object({ status: z.literal("ready") }),
          503: z.object({ status: z.literal("unavailable") }),
        },
      },
    },
    async (_req, reply) => {
      reply.header("cache-control", "no-store");
      if (isMyDocPaused(deps.config.mydocPauseFile))
        return reply.code(503).send({ status: "unavailable" });
      if (["staging", "production"].includes(deps.config.profile) && !deps.authProvider.available)
        return reply.code(503).send({ status: "unavailable" });
      if (!(await deps.storage.ready())) return reply.code(503).send({ status: "unavailable" });
      return reply.code(200).send({ status: "ready" });
    },
  );

  r.get(
    "/v1/meta/capabilities",
    {
      schema: {
        tags: ["meta"],
        summary: "Режим каждой группы операций по клиникам: live / demo / unavailable",
        response: { 200: CapabilitiesResponseSchema },
      },
    },
    async () => ({
      authProvider: deps.config.authProvider,
      clinics: Object.fromEntries(
        (await deps.registry.list()).map((c) => [c.id, fullCapabilities(c.capabilities)]),
      ),
    }),
  );
}
