import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";

import { createHarness, PHONES } from "../apps/gateway/src/test/harness";

const database = new URL(process.env.TEST_DATABASE_URL ?? "");
if (!["127.0.0.1", "localhost", "[::1]"].includes(database.hostname)) {
  throw new Error("Use a local, isolated PostgreSQL test database.");
}
const view = process.argv[2] ?? "summary";
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const rows = [];
const size = 30;

type Span = [number, number];
function elapsedIn(spans: Span[]) {
  let end = -Infinity;
  let elapsed = 0;
  for (const [start, finished] of spans.sort((a, b) => a[0] - b[0])) {
    elapsed += Math.max(0, finished - Math.max(start, end));
    end = Math.max(end, finished);
  }
  return elapsed;
}

async function runSample(sample: number) {
  let phase: string | undefined;
  let timing: number[] = [];
  let db: Span[] = [];
  let network: Span[] = [];
  const endpoints = new Map<string, number>();
  const harness = await createHarness({
    config: { MYDOC_MIN_TIME_MS: "2000" },
    wrapFetch: (fetch) => async (input: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(input)).pathname.split("/").pop()!;
      if (phase) endpoints.set(path, (endpoints.get(path) ?? 0) + 1);
      return fetch(input, init);
    },
  });
  try {
    const { tokens } = await harness.login("patient", PHONES.p1);
    // Instruments the existing limiter timing callback in the synthetic harness only.
    for (const id of ["alpha", "beta"]) {
      const client = await harness.deps.registry.client(id);
      const options = (
        client as unknown as {
          options: { onTiming?: (queueMs: number, upstreamMs: number) => void };
        }
      ).options;
      const original = options.onTiming;
      options.onTiming = (queue, upstream) => {
        if (phase) {
          const now = performance.now();
          timing.push(queue, upstream);
          network.push([now - upstream - queue, now]);
        }
        original?.(queue, upstream);
      };
    }
    const { pool } = harness.deps.storage as unknown as {
      pool: { query(...args: unknown[]): Promise<unknown> };
    };
    const query = pool.query.bind(pool);
    pool.query = async (...args) => {
      const started = performance.now();
      try {
        return await query(...args);
      } finally {
        if (phase) db.push([started, performance.now()]);
      }
    };
    for (const label of ["first", "repeat"]) {
      timing = [];
      db = [];
      network = [];
      endpoints.clear();
      phase = label;
      const start = performance.now();
      const response = await harness.get(
        `/v1/patient/appointments?scope=upcoming&view=${view}`,
        tokens.accessToken,
      );
      const elapsed = performance.now() - start;
      phase = undefined;
      const { appointments, unavailableClinics } = response.json();
      if (
        response.statusCode !== 200 ||
        !appointments?.length ||
        unavailableClinics?.length ||
        timing.length !== 2 * [...endpoints.values()].reduce((a, b) => a + b, 0) ||
        !db.length
      ) {
        throw new Error("Invalid synthetic measurement");
      }
      rows.push({
        revision,
        sample,
        view,
        phase: label,
        elapsed,
        upstreamCalls: timing.length / 2,
        limiterQueueSum: timing.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0),
        upstreamSum: timing.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0),
        dbWall: elapsedIn([...db]),
        gatewayResidual: Math.max(0, elapsed - elapsedIn([...db, ...network])),
        responseBytes: Buffer.byteLength(response.body),
        endpoints: Object.fromEntries(endpoints),
      });
    }
  } finally {
    await harness.close();
  }
}
for (let i = 0; i < size; i += 5) {
  await Promise.all(Array.from({ length: 5 }, (_, n) => runSample(i + n + 1)));
}
for (const row of rows) console.log(JSON.stringify(row));
