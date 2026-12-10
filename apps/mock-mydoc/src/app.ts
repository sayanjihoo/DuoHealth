import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { BadQueryError, fail } from "./envelope";
import { MockBusinessError } from "./journal";
import { registerDemoMisRoutes } from "./routes/demoMis";
import { registerDemoFiles, registerRecordsRoutes } from "./routes/records";
import { registerDocumentedRoutes } from "./routes/documented";
import { registerProposedRoutes } from "./routes/proposed";
import { registerDocumentRoutes } from "./routes/documents";
import { COUNTRIES, seedSubscribers } from "./seed";
import { createStore, type MockStore, type Subscriber } from "./store";

declare module "fastify" {
  interface FastifyRequest {
    subscriber: Subscriber | null;
    mockStore: MockStore;
  }
}

export interface MockOptions {
  tokens: { alpha: string; beta: string };
  /** Base URL used in generated links (receipts). */
  publicBaseUrl: string;
  /** Simulate the documented limit of 1 request / 2 s per token. */
  enforceRateLimit?: boolean;
  minIntervalMs?: number;
  latencyMs?: number;
  logger?: boolean;
  /** Override "today" (YYYY-MM-DD) for deterministic tests. */
  today?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function buildMockApp(options: MockOptions): FastifyInstance & { store: MockStore } {
  const store = createStore(
    seedSubscribers({
      tokens: options.tokens,
      publicBaseUrl: options.publicBaseUrl,
      today: options.today,
    }),
    COUNTRIES,
  );
  const app = Fastify({ logger: options.logger ?? false });
  const lastRequestAt = new Map<string, number>();

  app.decorateRequest("subscriber", null);
  app.decorateRequest("mockStore", {
    getter(this: FastifyRequest) {
      return store;
    },
  });

  // The documentation allows application/x-www-form-urlencoded POST bodies as well as JSON.
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
  );

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof MockBusinessError)
      return reply.code(error.httpStatus).send(fail(error.message));
    if (error instanceof BadQueryError || error instanceof RangeError)
      return reply.code(200).send(fail(error.message));
    const { statusCode: status, message } = error as { statusCode?: number; message?: string };
    if (status && status >= 400 && status < 500)
      return reply.code(status).send(fail(message ?? "Bad request"));
    app.log.error(error);
    return reply.code(500).send(fail("Internal server error"));
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send(fail("Not found")));

  app.get("/health", async () => ({
    status: "ok",
    mock: true,
    subscribers: store.subscribers.length,
  }));
  registerDemoMisRoutes(app, store);
  registerDemoFiles(app, store);

  const authenticate = async (req: FastifyRequest) => {
    const header = req.headers.authorization;
    const subscriber = header ? store.bySubscriberToken(header) : undefined;
    if (!subscriber) {
      const error = new MockBusinessError(
        "Unauthorized: передайте токен подписчика в заголовке Authorization без префикса Bearer",
        401,
      );
      throw error;
    }
    if (options.enforceRateLimit) {
      const now = Date.now();
      const last = lastRequestAt.get(subscriber.token) ?? 0;
      if (now - last < (options.minIntervalMs ?? 2000)) {
        throw new MockBusinessError("Too many requests: не более одного запроса в 2 секунды", 429);
      }
      lastRequestAt.set(subscriber.token, now);
    }
    if (options.latencyMs) await sleep(options.latencyMs);
    req.subscriber = subscriber;
  };

  app.register(
    async (api) => {
      api.addHook("onRequest", authenticate);
      registerDocumentedRoutes(api);
    },
    { prefix: "/api" },
  );
  app.register(
    async (proposed) => {
      proposed.addHook("onRequest", authenticate);
      registerProposedRoutes(proposed);
      registerRecordsRoutes(proposed, () => options.publicBaseUrl);
      registerDocumentRoutes(proposed, () => options.publicBaseUrl);
    },
    { prefix: "/api/x-proposed" },
  );

  return Object.assign(app, { store });
}
