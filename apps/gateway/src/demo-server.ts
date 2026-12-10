/**
 * DEMO deployment in ONE process and ONE port, for the hackathon jury:
 *   /            — web build of the app (if WEB_DIST_DIR is set)
 *   /v1, /docs   — the gateway (Swagger UI on /docs)
 *   /demo-mis    — read-only «Демо-МИС» page of the mock (journal and protocols)
 *
 * The mock MyDoc runs in the same process; the gateway reaches it through the very same MyDoc
 * client and per-clinic limiter as a real clinic (fetch is routed into the mock via inject()).
 * A clinic added with a real MyDoc URL still goes over the network. Not for the pilot: there the
 * gateway (src/server.ts) talks to api.my-doc.kz.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyReply } from "fastify";
import { buildMockApp } from "@mydoc/mock-mydoc";
import { createInjectFetch } from "@mydoc/mock-mydoc/testing";
import { AppError } from "@mydoc/shared";
import { buildGateway } from "./app";
import { loadConfig } from "./config";

const MOCK_ORIGIN = "http://mock.internal";

const base = loadConfig();
const publicUrl = (process.env.PUBLIC_URL ?? `http://localhost:${base.port}`).replace(/\/+$/, "");
const webDir = process.env.WEB_DIST_DIR ? resolve(process.env.WEB_DIST_DIR) : null;

const mock = buildMockApp({
  tokens: base.mock.tokens,
  // Receipt links of the demo clinics point at this same host (/demo-checks/...).
  publicBaseUrl: publicUrl,
  enforceRateLimit: false,
  logger: false,
});
await mock.ready();
const intoMock = createInjectFetch(mock);
const mydocFetch = ((input: string | URL | Request, init?: RequestInit) =>
  String(input).startsWith(MOCK_ORIGIN)
    ? intoMock(input, init)
    : fetch(input, init)) as typeof fetch;

const config = {
  ...base,
  demoSeedClinics: true,
  mock: { ...base.mock, url: `${MOCK_ORIGIN}/api` },
};
const { app, deps } = await buildGateway({ config, mydocFetch });

// Pages of the mock, served on the same host.
const forward = async (url: string, reply: FastifyReply) => {
  const res = await mock.inject({ method: "GET", url });
  return reply
    .code(res.statusCode)
    .type(String(res.headers["content-type"] ?? "text/html; charset=utf-8"))
    // rawPayload, not body: PNG signatures and seals must reach the browser byte for byte.
    .send(res.rawPayload);
};
app.get("/demo-mis", { schema: { hide: true } }, (req, reply) => forward(req.url, reply));
app.get("/demo-checks/:sub/:token", { schema: { hide: true } }, (req, reply) =>
  forward(req.url, reply),
);
app.get("/demo-files/:sub/:name", { schema: { hide: true } }, (req, reply) =>
  forward(req.url, reply),
);

if (webDir && existsSync(resolve(webDir, "index.html"))) {
  await app.register(fastifyStatic, { root: webDir, prefix: "/", wildcard: false, index: false });
  // Expo Router web build is a single-page app: unknown GET paths get index.html.
  app.get("/*", { schema: { hide: true } }, (req, reply) => {
    const path = req.url.split("?")[0] ?? "/";
    if (path.startsWith("/v1/") || path.startsWith("/docs")) {
      return reply.code(404).send(new AppError("NOT_FOUND").toBody());
    }
    return reply.type("text/html; charset=utf-8").sendFile("index.html");
  });
}

await app.listen({ host: config.host, port: config.port });
app.log.info(
  { web: Boolean(webDir), publicUrl },
  `Demo ready · app ${publicUrl}/ · Swagger ${publicUrl}/docs · Демо-МИС ${publicUrl}/demo-mis`,
);
// The change feed starts even if the warm-up fails (sync has its own error handling).
deps.sync.start();
void deps.registry
  .warmUp()
  .then(async () => deps.directory.warmUp((await deps.registry.list()).map((c) => c.id)))
  .catch(() => undefined);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void Promise.all([app.close(), mock.close()]).then(() => process.exit(0));
  });
}
