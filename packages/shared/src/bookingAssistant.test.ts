import { describe, expect, it } from "vitest";
import { filterAssistantStarts, parseBookingRequest } from "./bookingAssistant";

describe("booking assistant filters", () => {
  const today = "2026-12-11";
  const places = ["Центр", "Орталық"];

  it("keeps Kazakh and Russian search semantics equivalent", () => {
    const ru = parseBookingRequest(
      "Нужен кардиолог завтра после 15:00, филиал Центр",
      places,
      today,
    );
    const kk = parseBookingRequest(
      "Ертең 15:00-ден кейін Орталық филиалында жүрек дәрігері керек",
      places,
      today,
    );
    expect(kk).toEqual(ru);
    expect(ru).toEqual({
      serviceTerms: ["кардиолог"],
      from: "2026-12-12",
      to: "2026-12-12",
      after: "15:00",
    });
  });

  it("honors date ranges, latest time, next week and exact time", () => {
    expect(parseBookingRequest("УЗИ с 2026-12-12 по 2026-12-14 до 11:00", places, today)).toEqual({
      serviceTerms: ["узи"],
      from: "2026-12-12",
      to: "2026-12-14",
      before: "11:00",
    });
    expect(parseBookingRequest("терапевт на следующей неделе в 9:30", places, today)).toEqual({
      serviceTerms: ["терапевт"],
      from: "2026-12-14",
      to: "2026-12-20",
      after: "09:30",
      before: "09:30",
    });
  });

  it("asks about invalid dates and hours", () => {
    expect(parseBookingRequest("Кардиолог на 2026-12-32", places, today)).toBe("date");
    expect(parseBookingRequest("Кардиолог после 25:00", places, today)).toBe("time");
  });

  it("only returns upstream times that match the requested window", () => {
    const filters = { serviceTerms: [], from: today, to: today, after: "12:00", before: "16:00" };
    const times = [{ time: "11:30" }, { time: "12:30" }, { time: "16:15" }];
    expect(filterAssistantStarts({ date: today, times }, filters)).toEqual([
      { day: today, time: "12:30" },
    ]);
    expect(filterAssistantStarts({ date: "2026-12-12", times }, filters)).toEqual([]);
  });
});
