import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, { LogController, type FastifyInstance } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import { AppError } from "@mydoc/shared";
import { DemoAuthProvider, MyDocAuthProvider, type AuthProvider } from "./auth/provider";
import { SessionService } from "./auth/sessions";
import { ClinicDirectory } from "./clinics/directory";
import { ClinicRegistry } from "./clinics/registry";
import type { GatewayConfig } from "./config";
import { seedDemoAccounts, seedDemoClinics } from "./demo/seed";
import { onboardClinic } from "./clinics/onboarding";
import type { GatewayDeps } from "./http/context";
import { registerErrorHandling } from "./http/errors";
import { registerOperations } from "./http/operations";
import { isMyDocPaused } from "./lib/mydocPause";
import { registerAdminRoutes } from "./routes/admin";
import { registerAssistantRoutes } from "./routes/assistant";
import type { AssistantModelConfig } from "./assistant/model";
import { registerAuthRoutes, registerLogoutRoute } from "./routes/auth";
import { registerClinicRoutes } from "./routes/clinics";
import { registerDoctorRoutes } from "./routes/doctor";
import { registerMeRoutes } from "./routes/me";
import { registerInboxRoutes, registerWaitlistStats } from "./routes/inbox";
import { registerMetaRoutes } from "./routes/meta";
import { registerNotificationRoutes } from "./routes/notifications";
import { DisabledPushSender, ExpoPushSender, type PushSender } from "./notifications/push";
import { Notifications } from "./notifications/service";
import { registerPatientRoutes } from "./routes/patient";
import { registerPublicRoutes } from "./routes/public";
import { createMemoryStorage } from "./storage/memory";
import { createPostgresStorage } from "./storage/postgres";
import { SyncWorker } from "./sync/worker";
import { Waitlist } from "./waitlist/service";
import type { Storage } from "./storage/types";

export interface BuildOptions {
  config: GatewayConfig;
  storage?: Storage;
  /** Custom fetch for MyDoc calls (tests route it into the mock via inject). */
  mydocFetch?: typeof fetch;
  now?: () => number;
  assistantFetch?: typeof fetch;
  labPreviewModel?: AssistantModelConfig;
  logger?: boolean;
  /** Push transport; by default from PUSH_PROVIDER (tests pass MemoryPushSender). */
  pushSender?: PushSender;
}

/** Personal data and secrets never reach the logs. */
const REDACT = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-admin-key"]',
  "*.password",
  "*.phone",
  "*.iin",
  "*.code",
  "*.token",
  "*.expoPushToken",
  "*.refreshToken",
  "*.accessToken",
  "*.fio",
];

/** STORAGE=postgres — PostgreSQL (schema migrated at start); otherwise in-process memory. */
export async function createStorage(config: GatewayConfig): Promise<Storage> {
  if (config.storage === "postgres") {
    if (!config.databaseUrl) throw new Error("DATABASE_URL is required when STORAGE=postgres");
    const profile = config.profile;
    return createPostgresStorage({
      connectionString: config.databaseUrl,
      migrateOnStart: config.databaseMigrate,
      ...(profile === "demo" || profile === "staging" || profile === "production"
        ? { deploymentProfile: profile }
        : {}),
    });
  }
  return createMemoryStorage({ clinicsFile: config.clinicsFile });
}

export async function buildGateway(
  options: BuildOptions,
): Promise<{ app: FastifyInstance; deps: GatewayDeps }> {
  const { config } = options;
  const app = Fastify({
    logger:
      options.logger === false
        ? false
        : { level: config.logLevel, redact: { paths: REDACT, censor: "[redacted]" } },
    trustProxy: config.trustProxy,
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    bodyLimit: 256 * 1024,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const storage = options.storage ?? (await createStorage(config));
  try {
    const saved = await storage.clinics.list();
    if (
      (config.profile === "demo" && saved.some((clinic) => clinic.source !== "mock")) ||
      (["test-sandbox", "staging", "production"].includes(config.profile) &&
        saved.some((clinic) => clinic.source !== "mydoc"))
    ) {
      throw new Error("Database contains clinics from a different deployment profile");
    }
  } catch (error) {
    if (!options.storage && "close" in storage) {
      await (storage as { close(): Promise<void> }).close();
    }
    throw error;
  }
  app.log.info({ storage: storage.kind }, "storage ready");
  // A storage the gateway opened itself is closed with it (the pool of PostgreSQL connections).
  if (!options.storage && "close" in storage) {
    const closable = storage as { close(): Promise<void> };
    app.addHook("onClose", async () => closable.close());
  }
  const operations = registerOperations(app, config, options.now ?? Date.now);
  const mydocFetch: typeof fetch | undefined = config.mydocPauseFile
    ? async (input, init) => {
        if (isMyDocPaused(config.mydocPauseFile)) throw new Error("MyDoc integration paused");
        return (options.mydocFetch ?? fetch)(input, init);
      }
    : options.mydocFetch;
  const registry = new ClinicRegistry({
    accountSource: config.authProvider === "demo" ? "mock" : "mydoc",
    storage,
    tokenKey: config.clinicTokenKey,
    apiOrigins: config.mydocApiOrigins,
    minTimeMs: config.mydocMinTimeMs,
    timeoutMs: config.mydocTimeoutMs,
    onFailure: operations.recordMyDocFailure,
    onTiming: operations.recordMyDocTiming,
    ...(mydocFetch ? { fetch: mydocFetch } : {}),
    logger: { debug: (o, m) => app.log.debug(o, m), warn: (o, m) => app.log.warn(o, m) },
  });
  const sessions = new SessionService({
    storage,
    jwtSecret: config.jwtSecret,
    accessTokenTtlSec: config.accessTokenTtlSec,
    refreshTokenTtlDays: config.refreshTokenTtlDays,
    onRefreshReplay: operations.recordRefreshReplay,
    ...(options.now ? { now: options.now } : {}),
  });
  const authProvider: AuthProvider =
    config.authProvider === "demo"
      ? new DemoAuthProvider(storage, options.now)
      : new MyDocAuthProvider();
  const deps = {
    config,
    storage,
    registry,
    directory: new ClinicDirectory(registry, options.now),
    sessions,
    authProvider,
    now: options.now ?? Date.now,
  } as GatewayDeps;
  const pushSender =
    options.pushSender ??
    (config.push.provider === "expo"
      ? new ExpoPushSender(config.push.expoAccessToken)
      : new DisabledPushSender());
  deps.notifications = new Notifications(deps, pushSender, (o, m) => app.log.warn(o, m));
  deps.waitlist = new Waitlist(deps);
  deps.sync = new SyncWorker(deps, deps.waitlist, {
    intervalMs: config.syncIntervalMs,
    log: (o, m) => app.log.warn(o, m),
  });

  if (config.demoSeedClinics) await seedDemoClinics(storage, config);
  if (config.authProvider === "demo") await seedDemoAccounts(storage);
  for (const clinic of config.envClinics ?? []) {
    // Not verified here: a slow MyDoc must not keep the service from starting. A wrong token
    // shows up as «клиника недоступна» in the app and as a warning in the log.
    await onboardClinic(clinic, {
      storage,
      tokenKey: config.clinicTokenKey,
      apiOrigins: config.mydocApiOrigins,
      verify: false,
    });
    app.log.info({ clinicId: clinic.id }, "live clinic registered from environment");
  }

  registerErrorHandling(app);
  app.addHook("onRequest", async (req, reply) => {
    if (req.url.startsWith("/v1/auth/")) reply.header("cache-control", "no-store");
    const route = req.routeOptions.url;
    if (
      route !== "/health" &&
      route !== "/ready" &&
      route !== "/v1/auth/logout" &&
      isMyDocPaused(config.mydocPauseFile)
    ) {
      return reply
        .code(503)
        .header("cache-control", "no-store")
        .send(new AppError("MYDOC_UNAVAILABLE", "Доступ к MyDoc временно приостановлен.").toBody());
    }
    if (config.profile === "test-sandbox" && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      throw new AppError(
        "FORBIDDEN",
        "Публичный интерфейс тестового контура доступен только для чтения.",
      );
    }
  });
  await app.register(cors, {
    origin: config.corsOrigins.length ? config.corsOrigins : false,
    credentials: false,
    // @fastify/cors allows only GET/HEAD/POST by default — the web build also reschedules
    // (PATCH), cancels (DELETE) and saves protocols (PUT).
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type", "Accept", "Idempotency-Key"],
    maxAge: 600,
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => new AppError("RATE_LIMITED"),
  });
  await app.register(swagger, {
    openapi: {
      info: {
        title: "MyDoc Mobile Gateway API",
        description:
          "Тонкий шлюз между мобильным приложением MyDoc и существующим API MyDoc. Своей медицинской базы нет: " +
          "данные идут транзитом из MyDoc, шлюз проверяет права и соблюдает лимит 1 запрос / 2 с на клинику.",
        version: config.version,
      },
      components: {
        securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
      },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.decorateRequest("auth", null);

  // Public routes
  registerMetaRoutes(app, deps);
  registerWaitlistStats(app, deps);
  registerAuthRoutes(app, deps);
  registerAdminRoutes(app, deps, operations, mydocFetch);
  registerPublicRoutes(app, deps);

  // Everything below requires a valid session.
  await app.register(async (secured) => {
    secured.addHook("onRequest", async (req, reply) => {
      reply.header("cache-control", "no-store");
      const header = req.headers.authorization;
      if (!header?.startsWith("Bearer ")) throw new AppError("UNAUTHORIZED");
      req.auth = await sessions.authenticate(header.slice("Bearer ".length));
    });
    registerLogoutRoute(secured, deps);
    registerMeRoutes(secured, deps);
    registerClinicRoutes(secured, deps);
    registerPatientRoutes(secured, deps);
    registerAssistantRoutes(secured, {
      labChatEnabled: config.labChatEnabled,
      model: config.assistantModel,
      previewModel: config.authProvider === "demo" ? options.labPreviewModel : undefined,
      fetchModel: options.assistantFetch,
    });
    registerDoctorRoutes(secured, deps);
    registerInboxRoutes(secured, deps);
    registerNotificationRoutes(secured, deps);
  });

  app.addHook("onClose", async () => {
    deps.sync.stop();
    await registry.close();
  });

  return { app, deps };
}
