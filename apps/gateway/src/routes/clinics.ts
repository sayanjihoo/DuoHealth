import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { ClinicsQuerySchema, ClinicsResponseSchema } from "@mydoc/shared";
import { authOf, type GatewayDeps } from "../http/context";

export function registerClinicRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/clinics",
    {
      schema: {
        tags: ["clinics"],
        summary: "Клиники активной роли",
        description:
          "Пациент: purpose=records — клиники, где найдена его карточка; purpose=booking — все подключённые " +
          "клиники с онлайн-записью. Врач: только клиники и филиалы из его доступа (purpose игнорируется).",
        security: [{ bearerAuth: [] }],
        querystring: ClinicsQuerySchema,
        response: { 200: ClinicsResponseSchema },
      },
    },
    async (req) => {
      const auth = authOf(req);
      if (auth.role === "patient" && req.query.purpose === "booking") {
        return deps.registry.publicList(
          (await deps.registry.list())
            .filter((record) => record.capabilities.booking !== "unavailable")
            .map((record) => ({ record })),
        );
      }

      const memberships = await deps.storage.memberships.listByUser(auth.user.id, auth.role);
      const byClinic = new Map(memberships.map((membership) => [membership.clinicId, membership]));
      return deps.registry.publicList(
        (await deps.registry.accountClinics()).flatMap((record) => {
          const membership = byClinic.get(record.id);
          if (!membership) return [];
          return [{ record, branchIds: auth.role === "doctor" ? membership.branchIds : [] }];
        }),
      );
    },
  );
}
