import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import { z } from "zod";
import type { AssistantModelConfig } from "./assistant/model";
import { clinicsFromEnv } from "./clinics/env";
import type { NewClinic } from "./clinics/onboarding";

const bool = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform((v) => v === "true" || v === "1");

const httpsOrigins = z.string().transform((input, ctx) => {
  const values = input
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if (
    !values.length ||
    values.some((value) => {
      try {
        const url = new URL(value);
        return url.protocol !== "https:" || url.origin !== value;
      } catch {
        return true;
      }
    })
  ) {
    ctx.addIssue({ code: "custom", message: "Use comma-separated HTTPS origins without paths" });
    return z.NEVER;
  }
  return [...new Set(values)];
});

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DEPLOYMENT_PROFILE: z
    .enum(["development", "test", "demo", "test-sandbox", "staging", "production"])
    .optional(),
  TRUST_PROXY_CIDRS: z.string().default(""),
  GATEWAY_HOST: z.string().default("0.0.0.0"),
  GATEWAY_PORT: z.coerce.number().int().default(8080),
  PORT: z.coerce.number().int().optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ORIGINS: z.string().default(""),

  ASSISTANT_OPENAI_API_KEY: z.string().optional(),
  ASSISTANT_OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  ASSISTANT_LAB_CHAT_ENABLED: bool,
  AUTH_PROVIDER: z.enum(["demo", "mydoc"]).default("demo"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().min(60).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(30),
  CLINIC_TOKEN_ENC_KEY: z
    .string()
    .refine(
      (v) => isBase64Key(v) || v.length >= 32,
      "CLINIC_TOKEN_ENC_KEY must be 32 bytes in base64 or a passphrase of at least 32 characters",
    ),
  /** Opens /admin and /v1/admin/* (connecting clinics). Empty = no admin surface at all. */
  ADMIN_API_KEY: z
    .string()
    .default("")
    .refine(
      (v) => v === "" || v.length >= 24,
      "ADMIN_API_KEY must be empty or at least 24 characters — generate one with `openssl rand -base64 32`",
    ),
  /** Login attempts per minute per IP + phone */
  LOGIN_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(10),

  MYDOC_API_ORIGINS: httpsOrigins.prefault("https://api.my-doc.kz"),
  MYDOC_FILE_ORIGINS: httpsOrigins.prefault("https://api.my-doc.kz"),
  MYDOC_PAUSE_FILE: z.string().refine(isAbsolute, "Use an absolute path").optional(),
  MYDOC_ALLOW_FIRST_BOOKING: bool,
  MYDOC_MIN_TIME_MS: z.coerce.number().int().min(0).default(2000),
  MYDOC_TIMEOUT_MS: z.coerce.number().int().min(1000).default(10_000),
  /** Poll of /journaldatalog per clinic (inbox, slot cache, waitlist). 0 = off (tests). */
  SYNC_INTERVAL_MS: z.coerce.number().int().min(0).default(20_000),

  /** expo = Expo Push API (APNs/FCM); off = inbox only */
  PUSH_PROVIDER: z.enum(["expo", "off"]).default("expo"),
  /** Only if "enhanced push security" is on for the EAS project. Secret: env only. */
  EXPO_ACCESS_TOKEN: z.string().optional(),

  STORAGE: z.enum(["memory", "postgres"]).default("memory"),
  DATABASE_URL: z.string().optional(),
  DATABASE_MIGRATE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  BACKUP_RECEIPT_PATH: z.string().min(1).optional(),
  BACKUP_MAX_AGE_HOURS: z.coerce.number().int().positive().default(26),
  /** JSON file with clinics added by `pnpm clinic:add` (used with STORAGE=memory). */
  CLINICS_FILE: z.string().optional(),

  DEMO_SEED_CLINICS: bool,
  MOCK_MYDOC_URL: z.string().url().default("http://localhost:4010/api"),
  MOCK_TOKEN_ALPHA: z.string().default("demo-subscriber-token-alpha"),
  MOCK_TOKEN_BETA: z.string().default("demo-subscriber-token-beta"),
});

export type Env = z.infer<typeof EnvSchema>;

/** `openssl rand -base64 32` output: exactly 32 bytes. */
function isBase64Key(v: string): boolean {
  return /^[A-Za-z0-9+/]{43}=$/.test(v) && Buffer.from(v, "base64").length === 32;
}

/**
 * The AES-256 key for clinic tokens. A long passphrase is accepted too (hashed to 32 bytes), so
 * the service can be set up from a hosting panel on a phone or tablet, without a terminal.
 */
function tokenKey(v: string): Buffer {
  return isBase64Key(v) ? Buffer.from(v, "base64") : createHash("sha256").update(v).digest();
}

export interface GatewayConfig {
  env: Env["NODE_ENV"];
  profile: NonNullable<Env["DEPLOYMENT_PROFILE"]>;
  trustProxy: false | string[];
  host: string;
  port: number;
  logLevel: Env["LOG_LEVEL"];
  corsOrigins: string[];
  assistantModel?: AssistantModelConfig;
  labChatEnabled: boolean;
  authProvider: Env["AUTH_PROVIDER"];
  jwtSecret: string;
  accessTokenTtlSec: number;
  refreshTokenTtlDays: number;
  clinicTokenKey: Buffer;
  adminApiKey: string;
  loginRateLimitPerMin: number;
  mydocApiOrigins: string[];
  mydocFileOrigins: string[];
  mydocPauseFile?: string | undefined;
  mydocAllowFirstBooking: boolean;
  mydocMinTimeMs: number;
  mydocTimeoutMs: number;
  syncIntervalMs: number;
  push: { provider: Env["PUSH_PROVIDER"]; expoAccessToken: string | undefined };
  storage: Env["STORAGE"];
  databaseUrl: string | undefined;
  databaseMigrate: boolean;
  backupReceiptPath: Env["BACKUP_RECEIPT_PATH"];
  backupMaxAgeHours: number;
  clinicsFile: string | undefined;
  demoSeedClinics: boolean;
  /** Live clinics from MYDOC_CLINIC_<ID>_* variables, registered at startup. */
  envClinics: NewClinic[];
  mock: { url: string; tokens: { alpha: string; beta: string } };
  version: string;
}

const WEAK_SECRETS = ["change-me", "AAAAAAAAAAAAAAAA"];

export function loadConfig(source: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid gateway configuration: ${issues}`);
  }
  const env = parsed.data;
  const key = tokenKey(env.CLINIC_TOKEN_ENC_KEY);
  const profile = env.DEPLOYMENT_PROFILE ?? (env.NODE_ENV === "test" ? "test" : "development");
  const envClinics = clinicsFromEnv(source);
  const corsOrigins = env.CORS_ORIGINS.split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  const trusted = env.TRUST_PROXY_CIDRS.split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  const managed = profile === "staging" || profile === "production";
  const live = managed || profile === "test-sandbox";

  if (profile === "demo" && (env.AUTH_PROVIDER !== "demo" || envClinics.length > 0)) {
    throw new Error("The demo profile accepts only synthetic identity and clinics");
  }
  if (env.MYDOC_PAUSE_FILE && (!live || env.AUTH_PROVIDER !== "mydoc")) {
    throw new Error("The MyDoc pause marker applies only to isolated MyDoc profiles");
  }
  if (
    live &&
    (env.AUTH_PROVIDER !== "mydoc" ||
      env.DEMO_SEED_CLINICS ||
      env.CLINICS_FILE ||
      env.MYDOC_ALLOW_FIRST_BOOKING ||
      env.ASSISTANT_LAB_CHAT_ENABLED ||
      env.ASSISTANT_OPENAI_API_KEY ||
      env.MYDOC_MIN_TIME_MS < 2_000)
  ) {
    throw new Error(
      "Live profiles require MyDoc identity, a 2 s limit and no demo, guest write or AI settings",
    );
  }
  if (profile === "test-sandbox" && (env.SYNC_INTERVAL_MS !== 0 || env.STORAGE !== "memory")) {
    throw new Error(
      "The read-only sandbox profile requires isolated memory and SYNC_INTERVAL_MS=0",
    );
  }
  if (managed) {
    let database: URL | undefined;
    try {
      database = new URL(env.DATABASE_URL ?? "");
    } catch {
      /* Report only the setting name. */
    }
    if (
      env.NODE_ENV !== "production" ||
      env.STORAGE !== "postgres" ||
      env.DATABASE_MIGRATE ||
      !database ||
      !["postgres:", "postgresql:"].includes(database.protocol) ||
      database.searchParams.getAll("sslmode").join(",") !== "verify-full"
    ) {
      throw new Error(
        "Staging and production require pre-migrated PostgreSQL with sslmode=verify-full",
      );
    }
    if (
      !isBase64Key(env.CLINIC_TOKEN_ENC_KEY) ||
      !/^[A-Za-z0-9+/]{64}$/.test(env.JWT_SECRET) ||
      env.ACCESS_TOKEN_TTL_SEC > 900 ||
      !httpsOrigins.safeParse(corsOrigins.join(",") || "https://unused.invalid").success
    ) {
      throw new Error(
        "Staging and production require random base64 keys, short access tokens and HTTPS origins",
      );
    }
  }

  if (env.NODE_ENV === "production") {
    if (WEAK_SECRETS.some((w) => env.JWT_SECRET.includes(w))) {
      throw new Error("JWT_SECRET is a placeholder — generate one with `openssl rand -base64 48`");
    }
    if (key.every((b) => b === 0)) {
      throw new Error(
        "CLINIC_TOKEN_ENC_KEY is a placeholder — generate one with `openssl rand -base64 32`",
      );
    }
  }
  // Always, not only in production: falling back to memory would silently lose data on restart.
  if (env.STORAGE === "postgres" && !env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is required when STORAGE=postgres (on Railway: ${{Postgres.DATABASE_URL}})",
    );
  }

  return {
    env: env.NODE_ENV,
    profile,
    trustProxy: trusted.length ? trusted : false,
    host: env.GATEWAY_HOST,
    port: env.PORT ?? env.GATEWAY_PORT,
    logLevel: env.LOG_LEVEL,
    corsOrigins,
    ...(env.ASSISTANT_OPENAI_API_KEY
      ? {
          assistantModel: {
            apiKey: env.ASSISTANT_OPENAI_API_KEY,
            model: env.ASSISTANT_OPENAI_MODEL,
          },
        }
      : {}),
    labChatEnabled: env.ASSISTANT_LAB_CHAT_ENABLED && env.AUTH_PROVIDER === "demo",
    authProvider: env.AUTH_PROVIDER,
    jwtSecret: env.JWT_SECRET,
    accessTokenTtlSec: env.ACCESS_TOKEN_TTL_SEC,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    clinicTokenKey: key,
    adminApiKey: env.ADMIN_API_KEY,
    loginRateLimitPerMin: env.LOGIN_RATE_LIMIT_PER_MIN,
    mydocApiOrigins: env.MYDOC_API_ORIGINS,
    mydocFileOrigins: env.MYDOC_FILE_ORIGINS,
    mydocPauseFile: env.MYDOC_PAUSE_FILE,
    mydocAllowFirstBooking: env.MYDOC_ALLOW_FIRST_BOOKING,
    mydocMinTimeMs: env.MYDOC_MIN_TIME_MS,
    mydocTimeoutMs: env.MYDOC_TIMEOUT_MS,
    syncIntervalMs: env.SYNC_INTERVAL_MS,
    push: { provider: env.PUSH_PROVIDER, expoAccessToken: env.EXPO_ACCESS_TOKEN || undefined },
    storage: env.STORAGE,
    databaseUrl: env.DATABASE_URL,
    databaseMigrate: env.DATABASE_MIGRATE,
    backupReceiptPath: env.BACKUP_RECEIPT_PATH,
    backupMaxAgeHours: env.BACKUP_MAX_AGE_HOURS,
    clinicsFile: env.CLINICS_FILE,
    demoSeedClinics: env.DEMO_SEED_CLINICS,
    envClinics,
    mock: {
      url: env.MOCK_MYDOC_URL,
      tokens: { alpha: env.MOCK_TOKEN_ALPHA, beta: env.MOCK_TOKEN_BETA },
    },
    version: process.env.npm_package_version ?? "0.1.0",
  };
}
