import { buildGateway } from "./app";
import { loadConfig } from "./config";
import { serveWebApp } from "./http/webApp";
import { serveExpoGoIos } from "./demo/expoGoIos";

const config = loadConfig();
if (config.env === "production" && config.profile === "development") {
  throw new Error("Set DEPLOYMENT_PROFILE for a deployed Gateway");
}
const { app, deps } = await buildGateway({ config });
// The live stand (Dockerfile.live) also serves the iOS bundle for Expo Go, bound to its own URL.
if (process.env.EXPO_GO_IOS_DIR && process.env.PUBLIC_URL) {
  await serveExpoGoIos(app, process.env.EXPO_GO_IOS_DIR, process.env.PUBLIC_URL);
}
// The live stand serves its own web build (same origin, like the demo).
const web = process.env.WEB_DIST_DIR ? await serveWebApp(app, process.env.WEB_DIST_DIR) : false;

await app.listen({ host: config.host, port: config.port });
app.log.info(
  {
    authProvider: config.authProvider,
    storage: deps.storage.kind,
    minTimeMs: config.mydocMinTimeMs,
    profile: config.profile,
    web,
  },
  `Gateway ready · Swagger UI: http://localhost:${config.port}/docs`,
);

// Warm reference data with background priority; failures are fine (lazy load later).
// The change feed starts even if the warm-up fails (sync has its own error handling).
deps.sync.start();
void deps.registry
  .warmUp()
  .then(async () => deps.directory.warmUp((await deps.registry.list()).map((c) => c.id)))
  .catch(() => app.log.warn("warm-up failed"));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
