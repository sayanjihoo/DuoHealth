import { describe, expect, it } from "vitest";
import {
  addDaysToMyDocDate,
  dayPartOf,
  formatMyDocDate,
  formatMyDocDateTime,
  formatMyDocTime,
  hhmmToSeconds,
  isMyDocDate,
  isoDateToMyDocDob,
  myDocDateToUnix,
  myDocDayTimeToDate,
  myDocDobToIsoDate,
  normalizeMyDocDay,
  normalizeMyDocTime,
  parseMyDocDateTime,
  secondsSinceMyDocMidnight,
  secondsToHHMM,
  unixToMyDocDate,
  unixToMyDocTime,
} from "./time";

describe("MyDoc time (fixed +05:00)", () => {
  it("parses wall-clock time as +05:00 regardless of the host time zone", () => {
    expect(parseMyDocDateTime("2026-12-11 09:30:00").toISOString()).toBe(
      "2026-12-11T04:30:00.000Z",
    );
    expect(parseMyDocDateTime("2026-12-11 09:30").toISOString()).toBe("2026-12-11T04:30:00.000Z");
  });

  it("round-trips format ↔ parse", () => {
    const value = "2026-12-13 23:59:59";
    expect(formatMyDocDateTime(parseMyDocDateTime(value))).toBe(value);
  });

  it("handles midnight and the UTC day boundary", () => {
    // 00:10 in Almaty is still the previous day in UTC.
    const d = parseMyDocDateTime("2026-12-14 00:10:00");
    expect(d.toISOString()).toBe("2026-12-13T19:10:00.000Z");
    expect(formatMyDocDate(d)).toBe("2026-12-14");
    expect(formatMyDocTime(d)).toBe("00:10");
    // 19:00 UTC is exactly midnight in Almaty.
    expect(formatMyDocDate(new Date("2026-12-13T19:00:00Z"))).toBe("2026-12-14");
    expect(formatMyDocDate(new Date("2026-12-13T18:59:59Z"))).toBe("2026-12-13");
  });

  it("rejects impossible dates and times", () => {
    expect(() => parseMyDocDateTime("2026-02-30 10:00:00")).toThrow(RangeError);
    expect(() => parseMyDocDateTime("2026-12-11 24:00:00")).toThrow(RangeError);
    expect(() => parseMyDocDateTime("11.12.2026 10:00")).toThrow(RangeError);
    expect(isMyDocDate("2026-02-29")).toBe(false);
    expect(isMyDocDate("2028-02-29")).toBe(true);
  });

  it("converts unix seconds to MyDoc date and time", () => {
    const unix = Date.UTC(2026, 11, 11, 4, 30) / 1000; // 09:30 Almaty
    expect(unixToMyDocDate(unix)).toBe("2026-12-11");
    expect(unixToMyDocTime(unix)).toBe("09:30");
    expect(myDocDateToUnix("2026-12-11")).toBe(Date.UTC(2026, 11, 10, 19, 0) / 1000);
  });

  it("normalises the different day formats MyDoc returns", () => {
    const midnight = myDocDateToUnix("2026-12-12");
    expect(normalizeMyDocDay(midnight)).toBe("2026-12-12");
    expect(normalizeMyDocDay(String(midnight))).toBe("2026-12-12");
    expect(normalizeMyDocDay("2026-12-12")).toBe("2026-12-12");
    expect(normalizeMyDocDay("2026-12-12 10:00:00")).toBe("2026-12-12");
    expect(() => normalizeMyDocDay("12.12.2026")).toThrow(RangeError);
  });

  it("normalises the different time formats MyDoc returns", () => {
    expect(normalizeMyDocTime("9:05")).toBe("09:05");
    expect(normalizeMyDocTime("14:30:00")).toBe("14:30");
    expect(normalizeMyDocTime(34200)).toBe("09:30");
    expect(normalizeMyDocTime(myDocDayTimeToDate("2026-12-12", "16:45").getTime() / 1000)).toBe(
      "16:45",
    );
  });

  it("converts seconds ↔ HH:MM including the end of the day", () => {
    expect(secondsToHHMM(0)).toBe("00:00");
    expect(secondsToHHMM(34200)).toBe("09:30");
    expect(secondsToHHMM(86400)).toBe("24:00");
    expect(hhmmToSeconds("09:30")).toBe(34200);
    expect(hhmmToSeconds("24:00")).toBe(86400);
    expect(() => hhmmToSeconds("24:01")).toThrow(RangeError);
    expect(() => secondsToHHMM(-1)).toThrow(RangeError);
  });

  it("converts date of birth between ISO and dd.mm.YYYY", () => {
    expect(isoDateToMyDocDob("1990-05-17")).toBe("17.05.1990");
    expect(myDocDobToIsoDate("17.05.1990")).toBe("1990-05-17");
    expect(() => myDocDobToIsoDate("31.02.1990")).toThrow(RangeError);
  });

  it("adds days across month and year boundaries", () => {
    expect(addDaysToMyDocDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToMyDocDate("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("computes seconds since MyDoc midnight and day parts", () => {
    expect(secondsSinceMyDocMidnight(new Date("2026-12-11T04:30:00Z"))).toBe(34200);
    expect(dayPartOf(hhmmToSeconds("11:59"))).toBe("morning");
    expect(dayPartOf(hhmmToSeconds("12:00"))).toBe("day");
    expect(dayPartOf(hhmmToSeconds("17:00"))).toBe("evening");
  });
});
