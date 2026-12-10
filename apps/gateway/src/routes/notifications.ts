import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  DeviceRegisterBodySchema,
  DeviceResponseSchema,
  NotificationSettingsResponseSchema,
  NotificationSettingsUpdateBodySchema,
} from "@mydoc/shared";
import { authOf, type GatewayDeps } from "../http/context";

const secured = [{ bearerAuth: [] }];

/** Push devices and per-event push settings of the active role (ТЗ 8.2). */
export function registerNotificationRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/v1/devices",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["notifications"],
        summary: "Получать push на этом телефоне",
        description:
          "Expo push token телефона привязывается к текущей сессии. Выход, истечение сессии или ответ " +
          "Expo «DeviceNotRegistered» удаляют устройство. Push приходят только для роли, активной на " +
          "этом телефоне, и только с нейтральным текстом.",
        security: secured,
        body: DeviceRegisterBodySchema,
        response: { 201: DeviceResponseSchema },
      },
    },
    async (req, reply) => {
      const device = await deps.notifications.registerDevice(authOf(req), req.body);
      return reply.code(201).send({ device });
    },
  );

  r.delete(
    "/v1/devices/:id",
    {
      schema: {
        tags: ["notifications"],
        summary: "Не получать push на этом телефоне",
        security: secured,
        params: z.object({ id: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      await deps.notifications.removeDevice(authOf(req), req.params.id);
      return reply.code(204).send(null);
    },
  );

  r.get(
    "/v1/notification-settings",
    {
      schema: {
        tags: ["notifications"],
        summary: "Настройки push активной роли",
        description:
          "По умолчанию push выключен для событий, которые клиника уже отправляет в WhatsApp, и " +
          "включён для остальных (более раннее время из листа ожидания, изменения в расписании врача). " +
          "Во входящие приложения события приходят всегда.",
        security: secured,
        response: { 200: NotificationSettingsResponseSchema },
      },
    },
    async (req) => deps.notifications.settings(authOf(req)),
  );

  r.put(
    "/v1/notification-settings",
    {
      schema: {
        tags: ["notifications"],
        summary: "Включить или выключить push по событиям",
        security: secured,
        body: NotificationSettingsUpdateBodySchema,
        response: { 200: NotificationSettingsResponseSchema },
      },
    },
    async (req) => deps.notifications.updateSettings(authOf(req), req.body),
  );
}
