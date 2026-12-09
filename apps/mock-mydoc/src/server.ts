import { buildMockApp } from "./app";

const port = Number(process.env.MOCK_PORT ?? process.env.PORT ?? 4010);
const host = process.env.MOCK_HOST ?? "0.0.0.0";
const publicBaseUrl = process.env.MOCK_PUBLIC_URL ?? `http://localhost:${port}`;

const app = buildMockApp({
  tokens: {
    alpha: process.env.MOCK_TOKEN_ALPHA ?? "demo-subscriber-token-alpha",
    beta: process.env.MOCK_TOKEN_BETA ?? "demo-subscriber-token-beta",
  },
  publicBaseUrl,
  enforceRateLimit: process.env.MOCK_ENFORCE_RATE_LIMIT === "true",
  latencyMs: Number(process.env.MOCK_LATENCY_MS ?? 0),
  logger: true,
});

app.listen({ port, host }).then(() => {
  app.log.info(`Mock MyDoc API: ${publicBaseUrl}/api · Демо-МИС: ${publicBaseUrl}/demo-mis`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
