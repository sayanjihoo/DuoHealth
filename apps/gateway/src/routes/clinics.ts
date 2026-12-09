import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { ClinicsQuerySchema, ClinicsResponseSchema, type Clinic } from "@mydoc/shared";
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
      const memberships = await deps.storage.memberships.listByUser(auth.user.id, auth.role);
      const records = await deps.registry.list();
      const clinics: Clinic[] = [];

      for (const record of records) {
        const membership = memberships.find((m) => m.clinicId === record.id);
        if (auth.role === "doctor") {
          if (membership) clinics.push(await deps.registry.toPublic(record, membership.branchIds));
        } else if (req.query.purpose === "records") {
          if (membership) clinics.push(await deps.registry.toPublic(record));
        } else if (record.capabilities.booking !== "unavailable") {
          clinics.push(await deps.registry.toPublic(record));
        }
      }
      return { clinics };
    },
  );
}
