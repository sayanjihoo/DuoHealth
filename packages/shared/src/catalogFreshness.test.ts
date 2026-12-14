import { describe, expect, it } from "vitest";
import { catalogFreshness } from "./catalogFreshness";

const now = new Date("2026-12-14T09:05:00Z"); // 14:05 in Almaty

describe("catalogFreshness", () => {
  it("shows a recent read in MyDoc time", () => {
    expect(catalogFreshness("2026-12-14T09:00:00Z", now)).toEqual({
      time: "14:00",
      day: "2026-12-14",
      sameDay: true,
      stale: false,
    });
  });

  it("labels a read older than 15 minutes as stale", () => {
    expect(catalogFreshness("2026-12-14T08:49:00Z", now).stale).toBe(true);
    expect(catalogFreshness("2026-12-14T08:51:00Z", now).stale).toBe(false);
  });

  it("reports the day of a read from yesterday", () => {
    const f = catalogFreshness("2026-12-13T18:30:00Z", now); // 23:30 on the 13th
    expect(f).toMatchObject({ day: "2026-12-13", sameDay: false, stale: true });
  });

  it("never shows an unknown or future time as current", () => {
    expect(catalogFreshness("not a date", now).stale).toBe(true);
    expect(catalogFreshness("2026-12-14T10:00:00Z", now).stale).toBe(true);
  });
});
