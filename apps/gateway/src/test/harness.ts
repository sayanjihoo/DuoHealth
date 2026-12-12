import { buildMockApp } from "@mydoc/mock-mydoc";
import { createInjectFetch } from "@mydoc/mock-mydoc/testing";
import type { AuthResponse } from "@mydoc/shared";
import { buildGateway } from "../app";
import type { AssistantModelConfig } from "../assistant/model";
import { loadConfig } from "../config";
import { MemoryPushSender } from "../notifications/push";
import { createPostgresStorage, type PostgresStorage } from "../storage/postgres";

/**
 * TEST_DATABASE_URL set → every harness runs on PostgreSQL in a schema of its own (dropped on
 * close), so the whole integration suite checks the PostgreSQL storage too. Unset → memory.
 */
async function testStorage(): Promise<PostgresStorage | undefined> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return undefined;
  const schema = `t_${process.pid}_${Math.random().toString(36).slice(2, 10)}`;
  return createPostgresStorage({ connectionString: url, schema, max: 3 });
}

async function dropTestStorage(storage: PostgresStorage): Promise<void> {
  const schema = (await storage.pool.query<{ s: string }>("select current_schema() as s")).rows[0]!
    .s;
  if (schema.startsWith("t_")) await storage.pool.query(`drop schema ${schema} cascade`);
  await storage.close();
}

export const TEST_TOKENS = { alpha: "test-token-alpha", beta: "test-token-beta" };
export const ADMIN_KEY = "test-admin-key-0123456789";

export const PHONES = {
  p1: "+7 700 000 00 01",
  p2: "+7 700 000 00 02",
  d1: "+7 700 000 01 01",
  d2: "+7 700 000 01 02",
  d3: "+7 700 000 01 03",
};

export function testConfig(overrides: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    JWT_SECRET: "test-secret-that-is-long-enough-0123456789",
    CLINIC_TOKEN_ENC_KEY: Buffer.alloc(32, 7).toString("base64"),
    MYDOC_API_ORIGINS: "https://api.my-doc.kz,https://mock.test,https://live.test",
    MYDOC_MIN_TIME_MS: "0",
    SYNC_INTERVAL_MS: "0",
    DEMO_SEED_CLINICS: "true",
    MOCK_MYDOC_URL: "http://mock.test/api",
    MOCK_TOKEN_ALPHA: TEST_TOKENS.alpha,
    MOCK_TOKEN_BETA: TEST_TOKENS.beta,
    ADMIN_API_KEY: ADMIN_KEY,
    LOGIN_RATE_LIMIT_PER_MIN: "1000",
    ...overrides,
  });
}

/** Gateway + mock MyDoc wired through inject(): no ports, no network. */
export async function createHarness(
  options: {
    wrapFetch?: (f: typeof fetch) => typeof fetch;
    assistantFetch?: typeof fetch;
    labPreviewModel?: AssistantModelConfig;
    config?: Record<string, string>;
    /** Gateway clock (the mock keeps the real one) */
    now?: () => number;
  } = {},
) {
  const mock = buildMockApp({ tokens: TEST_TOKENS, publicBaseUrl: "http://mock.test" });
  await mock.ready();
  const baseFetch = createInjectFetch(mock);
  const mydocFetch = options.wrapFetch ? options.wrapFetch(baseFetch) : baseFetch;
  const push = new MemoryPushSender();
  // Config first: a test that expects a bad config to throw gets no database schema at all.
  const config = testConfig(options.config);
  const pgStorage = await testStorage();
  const built = await buildGateway({
    ...(pgStorage ? { storage: pgStorage } : {}),
    config,
    mydocFetch,
    ...(options.assistantFetch ? { assistantFetch: options.assistantFetch } : {}),
    ...(options.labPreviewModel ? { labPreviewModel: options.labPreviewModel } : {}),
    pushSender: push,
    logger: false,
    ...(options.now ? { now: options.now } : {}),
  }).catch(async (error: unknown) => {
    // A test that expects a bad config to fail must not leave its schema behind.
    if (pgStorage) await dropTestStorage(pgStorage);
    await mock.close();
    throw error;
  });
  const { app, deps } = built;
  await app.ready();

  const login = async (kind: "patient" | "doctor", phone: string, password = "demo1234") => {
    const res = await app.inject({
      method: "POST",
      url: `/v1/auth/${kind}/login`,
      payload: { phone, password },
    });
    if (res.statusCode !== 200) throw new Error(`login failed ${res.statusCode}: ${res.body}`);
    return res.json() as AuthResponse;
  };

  const get = (url: string, token: string) =>
    app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}` } });

  return {
    app,
    deps,
    mock,
    /** Pushes that would have gone to Expo */
    push,
    login,
    get,
    close: async () => {
      await app.close();
      await mock.close();
      if (pgStorage) await dropTestStorage(pgStorage);
    },
  };
}
