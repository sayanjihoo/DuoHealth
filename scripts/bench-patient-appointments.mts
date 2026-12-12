import { createHarness, PHONES } from "../apps/gateway/src/test/harness";

const N = Number(process.env.DUO_SAMPLES ?? "8");
const rate = Number(process.env.DUO_MIN_TIME ?? "200");
const rows: {
  login: number;
  cold: number;
  warm: number;
  traces: { phase: string; path: string }[];
}[] = [];
for (let i = 0; i < N; i++) {
  const traces: { phase: string; path: string }[] = [];
  let phase = "login";
  const h = await createHarness({
    config: { MYDOC_MIN_TIME_MS: String(rate) },
    wrapFetch: (fetcher) => async (input, options) => {
      const url = new URL(String(input));
      traces.push({ phase, path: url.pathname });
      return fetcher(input, options);
    },
  });
  try {
    const start = performance.now();
    const { tokens } = await h.login("patient", PHONES.p1);
    const login = performance.now() - start;
    phase = "cold";
    const endpoint = "/v1/patient/appointments?scope=upcoming&view=summary";
    const read = async () => {
      const start = performance.now();
      const response = await h.get(endpoint, tokens.accessToken);
      if (response.statusCode !== 200 || !response.json().appointments.length)
        throw Error("bad response " + response.statusCode);
      return performance.now() - start;
    };
    const cold = await read();
    phase = "warm";
    const warm = await read();
    rows.push({ login, cold, warm, traces });
  } finally {
    await h.close();
  }
}
const pct = (items: number[], p: number) =>
  [...items].sort((a, b) => a - b)[Math.ceil(p * items.length) - 1]!.toFixed(1);
for (const phase of ["login", "cold", "warm"] as const) {
  const durations = rows.map((r) => r[phase]);
  const counts = rows.map((r) => r.traces.filter((x) => x.phase === phase).length);
  console.log(phase, {
    n: N,
    p50ms: pct(durations, 0.5),
    p95ms: pct(durations, 0.95),
    gatewayRequestsPerRun: 1,
    upstreamRequestsPerRun: [Math.min(...counts), Math.max(...counts)],
    paths: [...new Set(rows[0]!.traces.filter((x) => x.phase === phase).map((x) => x.path))],
  });
}
