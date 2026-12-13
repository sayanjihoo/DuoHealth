import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError, ClinicSchema, ClinicSourceSchema, WaitlistStatsSchema } from "@mydoc/shared";
import { ADMIN_CSP, ADMIN_HTML, ADMIN_JS } from "../admin/page";
import { NewClinicSchema, onboardClinic } from "../clinics/onboarding";
import { safeEqual } from "../lib/crypto";
import type { registerOperations } from "../http/operations";
import { audit, type GatewayDeps } from "../http/context";
import { waitlistReport } from "../waitlist/service";

const AdminClinicSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string().nullable(),
  source: ClinicSourceSchema,
  /** Whether MyDoc answered GET /branches with the stored token (cached for a day). */
  status: z.enum(["ok", "unavailable"]),
  branches: z.number().nullable(),
  createdAt: z.string(),
  waitlist: WaitlistStatsSchema,
});

/**
 * Pilot onboarding: connect a clinic at runtime (ТЗ 1.2). Everything here — the API and the
 * `/admin` page — answers 404 while ADMIN_API_KEY is empty, so a deployment without the key
 * shows no admin surface at all.
 */
export function registerAdminRoutes(
  app: FastifyInstance,
  deps: GatewayDeps,
  operations: ReturnType<typeof registerOperations>,
  fetchImpl?: typeof fetch,
): void {
  const requireAdmin = (req: FastifyRequest) => {
    const key = deps.config.adminApiKey;
    if (!key) throw new AppError("NOT_FOUND");
    const given = req.headers["x-admin-key"];
    if (typeof given !== "string" || !safeEqual(given, key)) throw new AppError("FORBIDDEN");
  };
  const typed = app.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/v1/admin/operations",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      requireAdmin(req);
      reply.header("cache-control", "no-store");
      return operations.snapshot();
    },
  );

  typed.get(
    "/v1/admin/clinics",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin"],
        summary: "Подключённые клиники и связь с их МИС (ключ администратора в X-Admin-Key)",
        headers: z.object({ "x-admin-key": z.string().optional() }),
        response: { 200: z.object({ clinics: z.array(AdminClinicSchema) }) },
      },
    },
    async (req, reply) => {
      requireAdmin(req);
      const records = await deps.registry.list();
      const [branches, metrics] = await Promise.all([
        Promise.allSettled(records.map((r) => deps.registry.branches(r.id))),
        Promise.all(
          records.map((r) => waitlistReport(deps, [r.id], r.source === "mock" ? "demo" : "mydoc")),
        ),
      ]);
      reply.header("cache-control", "no-store");
      return {
        clinics: records.map((r, i) => {
          const result = branches[i]!;
          return {
            id: r.id,
            name: r.name,
            city: r.city,
            source: r.source,
            status: result.status === "fulfilled" ? ("ok" as const) : ("unavailable" as const),
            branches: result.status === "fulfilled" ? result.value.length : null,
            createdAt: r.createdAt.toISOString(),
            waitlist: metrics[i]!,
          };
        }),
      };
    },
  );

  typed.post(
    "/v1/admin/clinics",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin"],
        summary: "Подключить клинику без выпуска приложения (ключ администратора в X-Admin-Key)",
        headers: z.object({ "x-admin-key": z.string().optional() }),
        body: NewClinicSchema,
        response: {
          201: z.object({
            clinic: ClinicSchema,
            branchesFound: z.number(),
            patientSourceId: z.number().nullable(),
          }),
        },
      },
    },
    async (req, reply) => {
      requireAdmin(req);
      if (deps.config.profile === "demo" || deps.config.profile === "test-sandbox") {
        throw new AppError("FORBIDDEN", "Клиники этого окружения настраивает оператор.");
      }
      const { record, branches } = await onboardClinic(req.body, {
        storage: deps.storage,
        tokenKey: deps.config.clinicTokenKey,
        apiOrigins: deps.config.mydocApiOrigins,
        verify: true,
        subscriberLimiter: (token) => deps.registry.limiterForToken(token),
        ...(fetchImpl ? { fetch: fetchImpl } : {}),
      });
      deps.registry.invalidate(record.id);
      await audit(deps, null, "admin.clinic_upsert", { clinicId: record.id });
      return reply
        .code(201)
        .header("cache-control", "no-store")
        .send({
          clinic: await deps.registry.toPublic(record, [], branches),
          branchesFound: branches.length,
          patientSourceId: record.patientSourceId,
        });
    },
  );

  // The page itself carries no data and no secrets; the key is typed in and kept in memory.
  const page = (type: string, body: string) => (_req: FastifyRequest, reply: FastifyReply) => {
    if (!deps.config.adminApiKey) throw new AppError("NOT_FOUND");
    return reply
      .type(type)
      .header("content-security-policy", ADMIN_CSP)
      .header("cache-control", "no-store")
      .header("x-content-type-options", "nosniff")
      .header("referrer-policy", "no-referrer")
      .header("x-frame-options", "DENY")
      .send(body);
  };
  const hidden = {
    schema: { hide: true },
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
  };
  app.get("/admin", hidden, page("text/html; charset=utf-8", ADMIN_HTML));
  app.get("/admin/app.js", hidden, page("text/javascript; charset=utf-8", ADMIN_JS));
}
