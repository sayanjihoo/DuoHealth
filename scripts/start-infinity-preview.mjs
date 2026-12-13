import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const web = resolve(process.argv[2] ?? resolve(root, "web"));
const port = Number(process.env.INFINITY_PREVIEW_PORT ?? "8080");
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  process.stderr.write("INFINITY_PREVIEW_PORT must be an integer between 1024 and 65535.\n");
  process.exit(1);
}
if (!existsSync(resolve(web, "index.html"))) {
  process.stderr.write("The Expo web export is missing. Pass its directory as the first argument.\n");
  process.exit(1);
}

const base = "http://127.0.0.1:" + port;
const server = spawn(process.execPath, ["--import", "tsx", "src/demo-server.ts"], {
  cwd: resolve(root, "apps/gateway"),
  stdio: "inherit",
  env: {
    ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    ...Object.fromEntries(
      ["ASSISTANT_OPENAI_API_KEY", "ASSISTANT_OPENAI_MODEL", "LAB_PREVIEW_BINARY", "LAB_PREVIEW_WEIGHTS", "LAB_PREVIEW_COMPACT"]
        .flatMap((key) => process.env[key] ? [[key, process.env[key]]] : []),
    ),
    DEPLOYMENT_PROFILE: "demo",
    AUTH_PROVIDER: "demo",
    STORAGE: "memory",
    PUSH_PROVIDER: "off",
    ASSISTANT_LAB_CHAT_ENABLED: "true",
    GATEWAY_HOST: "127.0.0.1",
    GATEWAY_PORT: String(port),
    PUBLIC_URL: base,
    WEB_DIST_DIR: web,
    JURY_DIST_DIR: resolve(root, "docs/demo"),
    JWT_SECRET: randomBytes(48).toString("base64"),
    CLINIC_TOKEN_ENC_KEY: randomBytes(32).toString("base64"),
    SYNC_INTERVAL_MS: "1500",
    MYDOC_MIN_TIME_MS: "0",
    LOG_LEVEL: "warn",
  },
});
process.stdout.write("DuoHealth Infinity synthetic demo: " + base + "/jury/\n");
server.once("error", () => {
  process.stderr.write("Could not start the demo Gateway. Install the locked workspace dependencies first.\n");
  process.exitCode = 1;
});
server.once("exit", (code, signal) => {
  process.exitCode = code ?? (signal === "SIGINT" || signal === "SIGTERM" ? 0 : 1);
});
process.on("SIGINT", () => server.kill("SIGTERM"));
process.on("SIGTERM", () => server.kill("SIGTERM"));
