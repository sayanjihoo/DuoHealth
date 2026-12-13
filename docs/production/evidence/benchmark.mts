import { resolve } from "node:path";
import { performance } from "node:perf_hooks";

const { createHarness, PHONES } = await import(resolve("apps/gateway/src/test/harness.ts"));
const sampleCount = 6;
const phases = ["first", "repeat"] as const;
type Phase = (typeof phases)[number];
type Sample = { elapsedMs: number; upstream: number; responseBytes: number };
const observations: Record<Phase, Sample[]> = { first: [], repeat: [] };

for (let index = 0; index < sampleCount; index++) {
  let upstream = 0;
  const harness = await createHarness({
    config: { MYDOC_MIN_TIME_MS: "2000" },
    wrapFetch: (next: typeof fetch) => async (input: string | URL | Request, init?: RequestInit) => {
      upstream++;
      return next(input, init);
    },
  });
  try {
    const { tokens } = await harness.login("patient", PHONES.p1);
    for (const phase of phases) {
      const count = upstream;
      const started = performance.now();
      const action = await harness.get(
        "/v1/patient/appointments?scope=upcoming&view=summary",
        tokens.accessToken,
      );
      if (action.statusCode !== 200 || !action.json().appointments.length) {
        throw new Error("Appointment response did not meet the benchmark contract");
      }
      observations[phase].push({
        elapsedMs: performance.now() - started,
        upstream: upstream - count,
        responseBytes: Buffer.byteLength(action.body),
      });
    }
  } finally {
    await harness.close();
  }
}
for (const phase of phases) {
  const samples = observations[phase];
  const durations = samples.map(({ elapsedMs }) => elapsedMs).sort((a, b) => a - b);
  const percentile = (p: number) => Math.round(durations[Math.ceil(durations.length * p) - 1]!);
  console.log(JSON.stringify({
    phase,
    sampleCount,
    p50Ms: percentile(0.50),
    p95Ms: percentile(0.95),
    upstreamPerRequest: samples.map(({ upstream }) => upstream),
    responseBytes: samples.map(({ responseBytes }) => responseBytes),
    failed: 0,
  }));
}
