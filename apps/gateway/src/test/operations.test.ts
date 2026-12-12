import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { ADMIN_KEY, createHarness } from "./harness";

it("reports lost readiness and recovery without calling MyDoc", async () => {
  const upstream = vi.fn<typeof fetch>();
  const harness = await createHarness({ wrapFetch: () => upstream });
  const readiness = vi.spyOn(harness.deps.storage, "ready").mockResolvedValueOnce(false);
  try {
    expect((await harness.app.inject("/health")).statusCode).toBe(200);
    expect((await harness.app.inject("/ready")).statusCode).toBe(503);
    expect((await harness.app.inject("/ready")).statusCode).toBe(200);
    expect(upstream).not.toHaveBeenCalled();
    expect(readiness).toHaveBeenCalledTimes(2);
  } finally {
    readiness.mockRestore();
    await harness.close();
  }
});

it("requires an admin key and exposes only aggregate telemetry and backup age", async () => {
  const dir = await mkdtemp(join(tmpdir(), "duohealth-ops-test-"));
  const path = join(dir, "receipt.json");
  let clock = Date.parse("2026-12-12T00:00:00Z");
  const harness = await createHarness({
    now: () => clock,
    config: { BACKUP_RECEIPT_PATH: path, BACKUP_MAX_AGE_HOURS: "26" },
    wrapFetch: (fetch) => async (input, init) => {
      if (new URL(String(input)).pathname.endsWith("/branches")) {
        throw new DOMException("synthetic-upstream-private-text", "TimeoutError");
      }
      return fetch(input, init);
    },
  });
  const operations = () =>
    harness.app.inject({ url: "/v1/admin/operations", headers: { "x-admin-key": ADMIN_KEY } });
  try {
    expect((await harness.app.inject("/v1/admin/operations")).statusCode).toBe(403);
    const incomingId = "private-inbound-header";
    const request = await harness.app.inject({
      url: "/v1/public/clinics?patient=synthetic-private-value",
      headers: { "request-id": incomingId },
    });
    expect(request.headers["x-request-id"]).toMatch(/^[a-f0-9-]{36}$/);
    const client = await harness.deps.registry.client("alpha");
    await expect(client.branches()).rejects.toMatchObject({ kind: "timeout" });
    const first = await operations();
    expect(first.json().mydoc.timeouts).toBeGreaterThan(0);
    expect(first.json().backup.status).toBe("unavailable");
    expect(first.body).not.toMatch(/synthetic|private-inbound|patient=/);
    expect(first.json().http["GET /v1/public/clinics"].requests).toBe(1);
    await writeFile(path, JSON.stringify({ snapshotAt: new Date(clock).toISOString(), copies: 2 }));
    expect((await operations()).json().backup.status).toBe("ok");
    clock += 26 * 3_600_000;
    expect((await operations()).json().backup.status).toBe("stale");
  } finally {
    await harness.close();
    await rm(dir, { recursive: true, force: true });
  }
});
