import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  AppointmentResponseSchema,
  ClinicIdSchema,
  InboxReadBodySchema,
  InboxResponseSchema,
  WaitlistCreateBodySchema,
  WaitlistResponseSchema,
  WaitlistStatsSchema,
  WaitlistSubscriptionResponseSchema,
  waitlistOfferDeadline,
} from "@mydoc/shared";
import { accountMemberships, authOf, requireRole, type GatewayDeps } from "../http/context";
import { waitlistReport } from "../waitlist/service";

const secured = [{ bearerAuth: [] }];

/** Inbox of the active role (ТЗ 4.11, 5.11) and the patient's waitlist (case, section 6). */
export function registerInboxRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/v1/inbox",
    {
      schema: {
        tags: ["inbox"],
        summary: "Входящие активной роли",
        description:
          "События ленты изменений MyDoc (/journaldatalog) и предложения листа ожидания. Тексты " +
          "нейтральные: без ФИО, услуг и врачей. WhatsApp-уведомления клиники не дублируются push-ами.",
        security: secured,
        response: { 200: InboxResponseSchema },
      },
    },
    async (req) => {
      const auth = authOf(req);
      const [stored, clinics, memberships] = await Promise.all([
        deps.storage.inbox.list(auth.user.id, auth.role, 100),
        deps.registry.accountClinics(),
        accountMemberships(deps, auth),
      ]);
      const allowed = new Set(memberships.map((membership) => membership.clinicId));
      const names = new Map(
        clinics
          .filter(
            (clinic) =>
              clinic.source === "mock" || auth.role !== "patient" || allowed.has(clinic.id),
          )
          .map((clinic) => [clinic.id, clinic.name]),
      );
      const items = stored.filter((item) => names.has(item.clinicId));
      return {
        items: await Promise.all(
          items.map(async (i) => {
            const offer = i.offerId ? await deps.storage.waitlist.getOffer(i.offerId) : null;
            const previous =
              offer && i.appointmentId
                ? await deps.storage.waitlist.get(offer.subscriptionId)
                : null;
            return {
              id: i.id,
              clinicId: i.clinicId,
              clinicName: names.get(i.clinicId) ?? i.clinicId,
              kind: i.kind,
              title: i.title,
              body: i.body,
              appointmentId: i.appointmentId,
              offerId: i.offerId,
              ...(offer
                ? {
                    offerState: {
                      expiresAt: waitlistOfferDeadline(offer).toISOString(),
                      outcome: offer.outcome,
                      ...(previous?.appointmentStart &&
                      previous.userId === auth.user.id &&
                      previous.appointmentId === i.appointmentId &&
                      previous.clinicId === i.clinicId
                        ? { previousStart: previous.appointmentStart }
                        : {}),
                      retryable: Boolean(offer.acceptedAt),
                    },
                  }
                : {}),
              day: i.day,
              time: i.time,
              createdAt: i.createdAt.toISOString(),
              read: i.readAt !== null,
            };
          }),
        ),
        unread: items.filter((i) => !i.readAt).length,
      };
    },
  );

  r.post(
    "/v1/inbox/read",
    {
      schema: {
        tags: ["inbox"],
        summary: "Отметить прочитанными",
        security: secured,
        body: InboxReadBodySchema,
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      const auth = authOf(req);
      await deps.storage.inbox.markRead(
        auth.user.id,
        auth.role,
        req.body.ids,
        new Date(deps.now()),
      );
      return reply.code(204).send(null);
    },
  );

  r.get(
    "/v1/patient/waitlist",
    {
      schema: {
        tags: ["patient: waitlist"],
        summary: "Мой лист ожидания",
        security: secured,
        response: { 200: WaitlistResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      const [stored, clinics, memberships] = await Promise.all([
        deps.storage.waitlist.listByUser(auth.user.id),
        deps.registry.accountClinics(),
        accountMemberships(deps, auth),
      ]);
      const current = new Set(memberships.map((membership) => membership.clinicId));
      const allowed = new Set(
        clinics
          .filter((clinic) => clinic.source === "mock" || current.has(clinic.id))
          .map((clinic) => clinic.id),
      );
      const subs = stored.filter((subscription) => allowed.has(subscription.clinicId));
      return { subscriptions: await Promise.all(subs.map((s) => deps.waitlist.toDto(s))) };
    },
  );

  r.post(
    "/v1/patient/waitlist",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["patient: waitlist"],
        summary: "Встать в лист ожидания",
        description:
          "«Нет удобного времени» (врач, услуги, период) или «Хочу раньше» (appointmentId — своя " +
          "запись). Когда в MyDoc освобождается подходящее время, до трёх первых подписчиков получают " +
          "предложение во входящих. Время в MyDoc не бронируется: кто первым записался, тот и получил.",
        security: secured,
        body: WaitlistCreateBodySchema,
        response: { 201: WaitlistSubscriptionResponseSchema },
      },
    },
    async (req, reply) => {
      const auth = requireRole(req, "patient");
      const sub = await deps.waitlist.subscribe(auth, req.body);
      return reply.code(201).send({ subscription: await deps.waitlist.toDto(sub) });
    },
  );

  r.delete(
    "/v1/patient/waitlist/:id",
    {
      schema: {
        tags: ["patient: waitlist"],
        summary: "Выйти из листа ожидания",
        security: secured,
        params: z.object({ id: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      const auth = requireRole(req, "patient");
      await deps.waitlist.cancel(auth, req.params.id);
      return reply.code(204).send(null);
    },
  );

  r.post(
    "/v1/patient/waitlist/offers/:id/accept",
    {
      schema: {
        tags: ["patient: waitlist"],
        summary: "Принять предложение: записаться или перенести свою запись",
        security: secured,
        params: z.object({ id: z.string().uuid() }),
        response: { 200: AppointmentResponseSchema },
      },
    },
    async (req) => {
      const auth = requireRole(req, "patient");
      return { appointment: await deps.waitlist.accept(auth, req.params.id) };
    },
  );
}

/** Public, no personal data: how many offers were sent and slots filled (pilot metric). */
export function registerWaitlistStats(app: FastifyInstance, deps: GatewayDeps): void {
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/meta/waitlist",
    {
      schema: {
        tags: ["meta"],
        summary: "Метрики листа ожидания демо-клиник",
        querystring: z.object({ clinicId: ClinicIdSchema.optional() }),
        response: { 200: WaitlistStatsSchema },
      },
    },
    async (req) => {
      const clinics = (await deps.registry.list()).filter(
        (c) => c.source === "mock" && (!req.query.clinicId || c.id === req.query.clinicId),
      );
      return waitlistReport(
        deps,
        clinics.map((c) => c.id),
        "demo",
      );
    },
  );
}
