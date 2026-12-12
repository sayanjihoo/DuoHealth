import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { MyDocClientOptions } from "@mydoc/mydoc-client";
import type { FastifyInstance } from "fastify";
import type { GatewayConfig } from "../config";

const latencyBoundsMs = [100, 250, 500, 1_000, 3_000, 10_000];
const receipt = z.object({ snapshotAt: z.iso.datetime(), copies: z.literal(2) });

export function registerOperations(app: FastifyInstance, config: GatewayConfig, now: () => number) {
  const http = new Map<
    string,
    { requests: number; errors: number; conflicts: number; latency: number[] }
  >();
  const mydoc = { failures: 0, timeouts: 0, rateLimited: 0, queueOverflows: 0 };

  app.addHook("onRequest", async (req, reply) => {
    reply.header("x-request-id", req.id);
  });
  app.addHook("onResponse", async (req, reply) => {
    // Use registered route templates only. Never record the request URI, body, IP or identifiers.
    const route = req.routeOptions.url;
    if (!route || !route.startsWith("/v1/") || route === "/v1/admin/operations") return;
    const key = `${req.method} ${route}`;
    const row = http.get(key) ?? {
      requests: 0,
      errors: 0,
      conflicts: 0,
      latency: Array<number>(latencyBoundsMs.length + 1).fill(0),
    };
    row.requests++;
    if (reply.statusCode >= 500) row.errors++;
    if (reply.statusCode === 409) row.conflicts++;
    const index = latencyBoundsMs.findIndex((bound) => reply.elapsedTime <= bound);
    const bucket = index < 0 ? latencyBoundsMs.length : index;
    row.latency[bucket] = (row.latency[bucket] ?? 0) + 1;
    http.set(key, row);
    if (reply.statusCode >= 500 || reply.statusCode === 409)
      req.log.warn(
        { route, status: reply.statusCode, ms: Math.round(reply.elapsedTime) },
        "gateway response",
      );
  });

  const recordMyDocFailure: NonNullable<MyDocClientOptions["onFailure"]> = (kind, status) => {
    mydoc.failures++;
    if (kind === "timeout") mydoc.timeouts++;
    if (status === 429) mydoc.rateLimited++;
    if (kind === "queue_overflow") mydoc.queueOverflows++;
  };

  async function getBackupStatus() {
    if (!config.backupReceiptPath) return { status: "unconfigured" };
    try {
      const result = receipt.parse(JSON.parse(await readFile(config.backupReceiptPath, "utf8")));
      const ms = now() - Date.parse(result.snapshotAt);
      if (ms < 0) return { status: "invalid" };
      return {
        status: ms >= config.backupMaxAgeHours * 3_600_000 ? "stale" : "ok",
        ageSeconds: Math.floor(ms / 1_000),
        copies: result.copies,
      };
    } catch {
      return { status: "unavailable" };
    }
  }

  return {
    recordMyDocFailure,
    async snapshot() {
      return {
        latencyBoundsMs,
        http: Object.fromEntries(http),
        mydoc,
        backup: await getBackupStatus(),
      };
    },
  };
}
