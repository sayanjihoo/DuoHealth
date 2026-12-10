import { describe, expect, it } from "vitest";
import { TtlCache } from "./cache";
import { decryptSecret, encryptSecret } from "./crypto";
import { loadConfig } from "../config";

describe("encryptSecret", () => {
  const key = Buffer.alloc(32, 1);

  it("round-trips and never contains the plain text", () => {
    const sealed = encryptSecret("subscriber-token", key);
    expect(sealed).not.toContain("subscriber-token");
    expect(decryptSecret(sealed, key)).toBe("subscriber-token");
  });

  it("uses a fresh IV every time and detects tampering", () => {
    const a = encryptSecret("x", key);
    expect(encryptSecret("x", key)).not.toBe(a);
    const [iv, tag, data] = a.split(".");
    expect(() => decryptSecret([iv, tag, `${data}A`].join("."), key)).toThrow();
    expect(() => decryptSecret(a, Buffer.alloc(32, 2))).toThrow();
  });
});

describe("TtlCache", () => {
  it("expires entries and evicts the least recently used", () => {
    let now = 0;
    const cache = new TtlCache<number>(2, () => now);
    cache.set("a", 1, 100);
    cache.set("b", 2, 100);
    cache.get("a");
    cache.set("c", 3, 100);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(1);
    now = 150;
    expect(cache.get("a")).toBeUndefined();
  });

  it("coalesces concurrent loads", async () => {
    const cache = new TtlCache<number>();
    let calls = 0;
    const load = async () => {
      calls += 1;
      return 42;
    };
    const values = await Promise.all([
      cache.getOrLoad("k", 1000, load),
      cache.getOrLoad("k", 1000, load),
    ]);
    expect(values).toEqual([42, 42]);
    expect(calls).toBe(1);
  });

  it("drops keys by prefix", () => {
    const cache = new TtlCache<number>();
    cache.set("slots:alpha:1", 1, 1000);
    cache.set("slots:beta:1", 2, 1000);
    cache.deletePrefix("slots:alpha:");
    expect(cache.get("slots:alpha:1")).toBeUndefined();
    expect(cache.get("slots:beta:1")).toBe(2);
  });
});

describe("loadConfig", () => {
  const base = {
    JWT_SECRET: "a-very-long-secret-value-for-tests-123456",
    CLINIC_TOKEN_ENC_KEY: Buffer.alloc(32, 9).toString("base64"),
  };

  it("refuses placeholder secrets in production", () => {
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: "production",
        JWT_SECRET: "change-me-to-a-long-random-string-at-least-32-chars",
      }),
    ).toThrow(/JWT_SECRET/);
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: "production",
        CLINIC_TOKEN_ENC_KEY: Buffer.alloc(32).toString("base64"),
      }),
    ).toThrow(/CLINIC_TOKEN_ENC_KEY/);
  });

  it("rejects a key of the wrong size", () => {
    expect(() => loadConfig({ ...base, CLINIC_TOKEN_ENC_KEY: "c2hvcnQ=" })).toThrow(/32 bytes/);
  });

  it("accepts a long passphrase as the token key (set up from a tablet)", () => {
    const a = loadConfig({ ...base, CLINIC_TOKEN_ENC_KEY: "kepty7-Gofxuz-wabsom-Tizpo3-Rumbek" });
    const b = loadConfig({ ...base, CLINIC_TOKEN_ENC_KEY: "kepty7-Gofxuz-wabsom-Tizpo3-Rumbel" });
    expect(a.clinicTokenKey).toHaveLength(32);
    expect(a.clinicTokenKey.equals(b.clinicTokenKey)).toBe(false);
    expect(loadConfig(base).clinicTokenKey.equals(Buffer.alloc(32, 9))).toBe(true);
  });

  it("defaults to the documented MyDoc limit", () => {
    expect(loadConfig(base).mydocMinTimeMs).toBe(2000);
  });
});
