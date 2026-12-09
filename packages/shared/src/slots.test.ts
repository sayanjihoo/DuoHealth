import { describe, expect, it } from "vitest";
import { generateStartTimes } from "./slots";
import { hhmmToSeconds } from "./time";

const w = (from: string, to: string) => ({ from: hhmmToSeconds(from), to: hhmmToSeconds(to) });
const times = (list: { time: string }[]) => list.map((s) => s.time);

describe("generateStartTimes", () => {
  it("offers grid starts that fit the whole visit", () => {
    expect(times(generateStartTimes([w("09:00", "10:00")], 20 * 60))).toEqual([
      "09:00",
      "09:15",
      "09:30",
    ]);
  });

  it("keeps the exact window start when it is off-grid", () => {
    expect(times(generateStartTimes([w("09:10", "10:00")], 20 * 60))).toEqual([
      "09:10",
      "09:15",
      "09:30",
    ]);
  });

  it("skips windows shorter than the visit and empty windows", () => {
    expect(generateStartTimes([w("09:00", "09:15"), w("10:00", "10:00")], 20 * 60)).toEqual([]);
  });

  it("merges several windows, sorts and labels day parts", () => {
    const result = generateStartTimes([w("17:00", "17:30"), w("11:30", "12:30")], 30 * 60, {
      stepMinutes: 30,
    });
    expect(result.map((s) => `${s.time} ${s.part}`)).toEqual([
      "11:30 morning",
      "12:00 day",
      "17:00 evening",
    ]);
  });

  it("drops starts before notBeforeSeconds (today)", () => {
    expect(
      times(
        generateStartTimes([w("09:00", "11:00")], 30 * 60, {
          notBeforeSeconds: hhmmToSeconds("09:40"),
        }),
      ),
    ).toEqual(["09:45", "10:00", "10:15", "10:30"]);
  });

  it("rejects a non-positive duration", () => {
    expect(() => generateStartTimes([w("09:00", "10:00")], 0)).toThrow(RangeError);
  });
});
