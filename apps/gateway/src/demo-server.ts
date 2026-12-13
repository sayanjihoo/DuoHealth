/**
 * DEMO deployment in ONE process and ONE port, for the hackathon jury:
 *   /            — web build of the app (if WEB_DIST_DIR is set)
 *   /v1, /docs   — the gateway (Swagger UI on /docs)
 *   /demo-mis    — read-only «Демо-МИС» page of the mock (journal and protocols)
 *   /jury        — guide and presentation for independent review
 *   /expo-go-ios — published iOS bundle and manifest (if EXPO_GO_IOS_DIR is set)
 *
 * The mock MyDoc runs in the same process; the gateway reaches it through the very same MyDoc
 * client and per-clinic limiter as a real clinic (fetch is routed into the mock via inject()).
 * The demo entry point dispatches only to the mock. The separate pilot entry point talks to MyDoc.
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
import { serveExpoGoIos } from "./demo/expoGoIos";
import { attachDemoMisState } from "./demo/misState";
import { createPreviewRuntime } from "./assistant/previewRuntime";

const MOCK_ORIGIN = "http://mock.internal";

const base = loadConfig({
  ...process.env,
  DEPLOYMENT_PROFILE: process.env.DEPLOYMENT_PROFILE ?? "demo",
});
if (
  !["demo", "development", "test"].includes(base.profile) ||
  (base.env === "production" && base.profile !== "demo")
) {
  throw new Error("The deployed demo entrypoint requires the demo profile");
}
const publicUrl = (process.env.PUBLIC_URL ?? `http://localhost:${base.port}`).replace(/\/+$/, "");
const webDir = process.env.WEB_DIST_DIR ? resolve(process.env.WEB_DIST_DIR) : null;
const juryDir = process.env.JURY_DIST_DIR ? resolve(process.env.JURY_DIST_DIR) : null;

const mock = buildMockApp({
  tokens: base.mock.tokens,
  // Receipt links of the demo clinics point at this same host (/demo-checks/...).
  publicBaseUrl: publicUrl,
  enforceRateLimit: false,
  logger: false,
});
await mock.ready();
const intoMock = createInjectFetch(mock);
// Set once the gateway (and its storage) is up: every write to the demo MIS schedules a save.
let misChanged: () => void = () => undefined;
const mydocFetch = ((input: string | URL | Request, init?: RequestInit) => {
  if (new URL(String(input)).origin !== MOCK_ORIGIN) {
    throw new Error("The demo entry point can only reach the in-process mock");
  }
  const method = (init?.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") misChanged();
  return intoMock(input, init);
}) as typeof fetch;

const config = {
  ...base,
  demoSeedClinics: true,
  mock: { ...base.mock, url: `${MOCK_ORIGIN}/api` },
};
const labRuntime = createPreviewRuntime(
  process.env.LAB_PREVIEW_BINARY,
  process.env.LAB_PREVIEW_WEIGHTS,
  process.env.LAB_PREVIEW_COMPACT === "1",
);
const { app, deps } = await buildGateway({
  config,
  mydocFetch,
  ...(labRuntime ? { labPreviewModel: labRuntime.model } : {}),
});
if (labRuntime) app.addHook("onClose", async () => labRuntime.stop());

// With PostgreSQL the demo MIS survives redeploys (src/demo/misState.ts).
const misState = await attachDemoMisState({
  storage: deps.storage,
  mock,
  clinicIds: (await deps.registry.list()).filter((c) => c.source === "mock").map((c) => c.id),
  maxAgeDays: Number(process.env.DEMO_STATE_MAX_AGE_DAYS ?? 7),
  persistent: deps.storage.kind === "postgres",
  log: (o, m) => app.log.info(o, m),
});
misChanged = misState.changed;

// Pages of the mock, served on the same host.
const forward = async (url: string, reply: FastifyReply) => {
  const res = await mock.inject({ method: "GET", url });
  return (
    reply
      .code(res.statusCode)
      .type(String(res.headers["content-type"] ?? "text/html; charset=utf-8"))
      // rawPayload, not body: PNG signatures and seals must reach the browser byte for byte.
      .send(res.rawPayload)
  );
};
app.get("/demo-mis", { schema: { hide: true } }, (req, reply) => forward(req.url, reply));
app.get("/demo-checks/:sub/:token", { schema: { hide: true } }, (req, reply) =>
  forward(req.url, reply),
);
app.get("/demo-files/:sub/:name", { schema: { hide: true } }, (req, reply) =>
  forward(req.url, reply),
);

if (process.env.EXPO_GO_IOS_DIR) {
  await serveExpoGoIos(app, process.env.EXPO_GO_IOS_DIR, publicUrl);
}

if (juryDir && existsSync(resolve(juryDir, "index.html"))) {
  await app.register(fastifyStatic, {
    root: juryDir,
    prefix: "/jury/",
    wildcard: false,
    index: ["index.html"],
    decorateReply: false,
  });
  app.get("/jury", { schema: { hide: true } }, (_req, reply) => reply.redirect("/jury/"));
}

if (webDir && existsSync(resolve(webDir, "index.html"))) {
  await app.register(fastifyStatic, { root: webDir, prefix: "/", wildcard: false, index: false });
  // Expo Router web build is a single-page app: unknown GET paths get index.html.
  app.get("/*", { schema: { hide: true } }, (req, reply) => {
    const path = req.url.split("?")[0] ?? "/";
    if (path.startsWith("/v1/") || path.startsWith("/docs") || path.startsWith("/expo-go-ios/")) {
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
    void misState
      .flush()
      .catch(() => undefined)
      .then(() => Promise.all([app.close(), mock.close()]))
      .then(() => process.exit(0));
  });
}
