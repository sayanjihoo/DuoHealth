import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  ActiveRoleBodySchema,
  AuthResponseSchema,
  ConsentBodySchema,
  MeSchema,
} from "@mydoc/shared";
import { audit, authOf, buildMe, type GatewayDeps } from "../http/context";

export function registerMeRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const security = [{ bearerAuth: [] }];

  r.get(
    "/v1/me",
    {
      schema: {
        tags: ["me"],
        summary: "Текущий пользователь, роли и клиники активной роли",
        security,
        response: { 200: MeSchema },
      },
    },
    async (req) => buildMe(deps, authOf(req)),
  );

  r.post(
    "/v1/me/active-role",
    {
      schema: {
        tags: ["me"],
        summary: "Переключить роль (только на роль, подтверждённую при входе)",
        security,
        body: ActiveRoleBodySchema,
        response: { 200: AuthResponseSchema },
      },
    },
    async (req) => {
      const auth = authOf(req);
      const { session, tokens } = await deps.sessions.switchRole(auth.session, req.body.role);
      const next = { user: auth.user, session, role: session.activeRole };
      await audit(deps, next, "auth.switch_role");
      return { tokens, me: await buildMe(deps, next) };
    },
  );

  r.post(
    "/v1/me/consent",
    {
      schema: {
        tags: ["me"],
        summary: "Согласие на обработку персональных данных",
        security,
        body: ConsentBodySchema,
        response: { 200: MeSchema },
      },
    },
    async (req) => {
      const auth = authOf(req);
      const user = await deps.storage.users.update(auth.user.id, {
        consentVersion: req.body.version,
        consentAcceptedAt: new Date(),
      });
      await audit(deps, auth, "consent.accept");
      return buildMe(deps, { ...auth, user });
    },
  );
}
