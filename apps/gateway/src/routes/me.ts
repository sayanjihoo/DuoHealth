import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  ActiveRoleBodySchema,
  AppError,
  AuthResponseSchema,
  ConsentBodySchema,
  MeSchema,
} from "@mydoc/shared";
import { audit, authOf, buildMe, type GatewayDeps } from "../http/context";

export function registerMeRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const security = [{ bearerAuth: [] }];
  const sessionDto = z.object({
    id: z.uuid(),
    current: z.boolean(),
    createdAt: z.iso.datetime(),
    lastUsedAt: z.iso.datetime(),
  });

  r.get(
    "/v1/me/sessions",
    {
      schema: {
        tags: ["me"],
        summary: "Активные устройства",
        security,
        response: { 200: z.object({ sessions: z.array(sessionDto) }) },
      },
    },
    async (req) => {
      const auth = authOf(req);
      const sessions = await deps.storage.sessions.listActive(auth.user.id, new Date(deps.now()));
      return {
        sessions: sessions.map((session) => ({
          id: session.id,
          current: auth.session.id === session.id,
          createdAt: session.createdAt.toISOString(),
          lastUsedAt: session.lastUsedAt.toISOString(),
        })),
      };
    },
  );

  r.delete(
    "/v1/me/sessions/:id",
    {
      schema: {
        tags: ["me"],
        summary: "Завершить сессию устройства",
        security,
        params: z.object({ id: z.uuid() }),
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      const auth = authOf(req);
      const session = await deps.storage.sessions.get(req.params.id);
      if (!session || session.userId !== auth.user.id) throw new AppError("NOT_FOUND");
      if (!session.revokedAt) {
        await deps.sessions.revoke(session.id);
        await deps.notifications.forgetSession(session.id);
        await audit(deps, auth, "device.session.revoke");
      }
      return reply.code(204).send(null);
    },
  );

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
