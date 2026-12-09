import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError, ClinicSchema } from "@mydoc/shared";
import { NewClinicSchema, onboardClinic } from "../clinics/onboarding";
import { safeEqual } from "../lib/crypto";
import { audit, type GatewayDeps } from "../http/context";

/** Pilot onboarding: connect a clinic at runtime. Disabled when ADMIN_API_KEY is empty. */
export function registerAdminRoutes(
  app: FastifyInstance,
  deps: GatewayDeps,
  fetchImpl?: typeof fetch,
): void {
  app.withTypeProvider<ZodTypeProvider>().post(
    "/v1/admin/clinics",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin"],
        summary: "Подключить клинику без выпуска приложения (ключ администратора в X-Admin-Key)",
        headers: z.object({ "x-admin-key": z.string().optional() }),
        body: NewClinicSchema,
        response: { 201: z.object({ clinic: ClinicSchema, branchesFound: z.number() }) },
      },
    },
    async (req, reply) => {
      const key = deps.config.adminApiKey;
      if (!key) throw new AppError("NOT_FOUND");
      if (!safeEqual(req.headers["x-admin-key"] ?? "", key)) throw new AppError("FORBIDDEN");
      const { record, branches } = await onboardClinic(req.body, {
        storage: deps.storage,
        tokenKey: deps.config.clinicTokenKey,
        verify: true,
        ...(fetchImpl ? { fetch: fetchImpl } : {}),
      });
      await deps.registry.invalidate(record.id);
      await audit(deps, null, "admin.clinic_upsert", { clinicId: record.id });
      return reply
        .code(201)
        .send({ clinic: await deps.registry.toPublic(record), branchesFound: branches });
    },
  );
}
