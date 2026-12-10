import { buildGateway } from "./app";
import { loadConfig } from "./config";

const config = loadConfig();
const { app, deps } = await buildGateway({ config });

await app.listen({ host: config.host, port: config.port });
app.log.info(
  {
    authProvider: config.authProvider,
    storage: deps.storage.kind,
    minTimeMs: config.mydocMinTimeMs,
  },
  `Gateway ready · Swagger UI: http://localhost:${config.port}/docs`,
);

// Warm reference data with background priority; failures are fine (lazy load later).
// The change feed starts even if the warm-up fails (sync has its own error handling).
deps.sync.start();
void deps.registry
  .warmUp()
  .then(async () => deps.directory.warmUp((await deps.registry.list()).map((c) => c.id)))
  .catch((error: unknown) => app.log.warn({ err: error }, "warm-up failed"));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
