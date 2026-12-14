import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  AppError,
  AuthResponseSchema,
  normalizePhone,
  OtpRequestBodySchema,
  OtpRequestResponseSchema,
  OtpVerifyBodySchema,
  PasswordLoginBodySchema,
  RefreshBodySchema,
  AuthTokensSchema,
  type AuthResponse,
  type Role,
} from "@mydoc/shared";
import { linkDoctorAccess, linkPatientCards, linkResolvedCards } from "../auth/linking";
import type { AuthIdentity } from "../auth/provider";
import { audit, buildMe, type GatewayDeps } from "../http/context";

/**
 * Brute-force protection on every login-like endpoint: per IP + phone, so one clinic Wi-Fi
 * (many users behind one IP) does not lock everybody out.
 */
function loginLimit(max: number) {
  return {
    rateLimit: {
      max,
      timeWindow: "1 minute",
      hook: "preHandler" as const,
      keyGenerator: (req: FastifyRequest) => {
        const phone = (req.body as { phone?: unknown } | undefined)?.phone;
        return `${req.ip}:${typeof phone === "string" ? (normalizePhone(phone) ?? "?") : "?"}`;
      },
    },
  };
}

function phoneOrFail(raw: string): string {
  const phone = normalizePhone(raw);
  if (!phone)
    throw new AppError("VALIDATION", "Введите номер телефона в формате +7 7XX XXX XX XX.", {
      fields: { phone: "Неверный номер" },
    });
  return phone;
}

const deviceOf = (req: FastifyRequest): string | null =>
  (req.headers["x-device"] as string | undefined) ?? req.headers["user-agent"] ?? null;

/** Creates the user, links clinics for every proven role and opens a session in `role`. */
async function establishSession(
  deps: GatewayDeps,
  identity: AuthIdentity,
  role: Role,
  deviceInfo: string | null,
): Promise<AuthResponse> {
  let user = await deps.storage.users.findByPhone(identity.phone);
  user ??= await deps.storage.users.create({
    phone: identity.phone,
    displayName: identity.displayName,
  });
  if (user.displayName !== identity.displayName) {
    user = await deps.storage.users.update(user.id, { displayName: identity.displayName });
  }

  const roles: Role[] = [];
  if (identity.patient?.cards) {
    const linked = await linkResolvedCards(
      deps.storage,
      deps.registry,
      user.id,
      identity.patient.cards,
      deps.now,
    );
    if (linked.memberships.length) roles.push("patient");
  } else if (identity.patient?.iin) {
    await linkPatientCards(
      deps.storage,
      deps.registry,
      user.id,
      identity.patient.iin,
      identity.phone,
      deps.now,
    );
    roles.push("patient");
  }
  if (identity.doctor) {
    const access = await linkDoctorAccess(deps.storage, deps.registry, user.id, identity, deps.now);
    if (access.length) roles.push("doctor");
  }
  if (!roles.includes(role)) {
    throw new AppError(
      "FORBIDDEN",
      "Нет доступа ни к одной подключённой клинике. Обратитесь к управляющему клиники.",
    );
  }

  const { session, tokens } = await deps.sessions.create(user, roles, role, deviceInfo);
  const auth = { user, session, role };
  await audit(deps, auth, "auth.login");
  return { tokens, me: await buildMe(deps, auth) };
}

const INVALID_CREDENTIALS = "Неверный номер телефона или пароль.";

export function registerAuthRoutes(app: FastifyInstance, deps: GatewayDeps): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const LOGIN_LIMIT = loginLimit(deps.config.loginRateLimitPerMin);

  r.post(
    "/v1/auth/patient/login",
    {
      config: LOGIN_LIMIT,
      schema: {
        tags: ["auth"],
        summary: "Вход пациента: телефон WhatsApp + пароль",
        body: PasswordLoginBodySchema,
        response: { 200: AuthResponseSchema },
      },
    },
    async (req) => {
      const phone = phoneOrFail(req.body.phone);
      const identity = await deps.authProvider.loginWithPassword(
        phone,
        req.body.password,
        "patient",
      );
      if (!identity) throw new AppError("UNAUTHORIZED", INVALID_CREDENTIALS);
      return establishSession(deps, identity, "patient", deviceOf(req));
    },
  );

  r.post(
    "/v1/auth/doctor/login",
    {
      config: LOGIN_LIMIT,
      schema: {
        tags: ["auth"],
        summary: "Вход врача: телефон + пароль от управляющего клиники",
        body: PasswordLoginBodySchema,
        response: { 200: AuthResponseSchema },
      },
    },
    async (req) => {
      const phone = phoneOrFail(req.body.phone);
      const identity = await deps.authProvider.loginWithPassword(
        phone,
        req.body.password,
        "doctor",
      );
      if (!identity) throw new AppError("UNAUTHORIZED", INVALID_CREDENTIALS);
      return establishSession(deps, identity, "doctor", deviceOf(req));
    },
  );

  r.post(
    "/v1/auth/doctor/otp/request",
    {
      config: LOGIN_LIMIT,
      schema: {
        tags: ["auth"],
        summary: "Отправить врачу одноразовый код в WhatsApp",
        body: OtpRequestBodySchema,
        response: { 200: OtpRequestResponseSchema },
      },
    },
    async (req) => {
      const phone = phoneOrFail(req.body.phone);
      const result = await deps.authProvider.requestOtp(phone);
      return { sent: true as const, channel: "whatsapp" as const, ...result };
    },
  );

  r.post(
    "/v1/auth/doctor/otp/verify",
    {
      config: LOGIN_LIMIT,
      schema: {
        tags: ["auth"],
        summary: "Вход врача по одноразовому коду",
        body: OtpVerifyBodySchema,
        response: { 200: AuthResponseSchema },
      },
    },
    async (req) => {
      const phone = phoneOrFail(req.body.phone);
      const identity = await deps.authProvider.loginWithOtp(phone, req.body.code);
      if (!identity)
        throw new AppError("UNAUTHORIZED", "Неверный или просроченный код. Запросите новый.");
      return establishSession(deps, identity, "doctor", deviceOf(req));
    },
  );

  r.post(
    "/v1/auth/refresh",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        tags: ["auth"],
        summary: "Обновить пару токенов (refresh-токен одноразовый)",
        body: RefreshBodySchema,
        response: { 200: z.object({ tokens: AuthTokensSchema }) },
      },
    },
    async (req) => ({ tokens: (await deps.sessions.refresh(req.body.refreshToken)).tokens }),
  );
}

export function registerLogoutRoute(app: FastifyInstance, deps: GatewayDeps): void {
  app.withTypeProvider<ZodTypeProvider>().post(
    "/v1/auth/logout",
    {
      schema: {
        tags: ["auth"],
        summary: "Выйти и отозвать сессию",
        security: [{ bearerAuth: [] }],
      },
    },
    async (req, reply) => {
      const auth = req.auth!;
      await deps.sessions.revoke(auth.session.id);
      await deps.notifications.forgetSession(auth.session.id);
      await audit(deps, auth, "auth.logout");
      return reply.code(204).send();
    },
  );
}
