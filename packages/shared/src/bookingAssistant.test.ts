import development from "../../../scripts/assistant-quality/development.json";
import holdout from "../../../scripts/assistant-quality/holdout.json";
import { describe, expect, it } from "vitest";
import {
  assistantWaitingRange,
  filterAssistantStarts,
  parseBookingRequest,
} from "./bookingAssistant";
import { resolveBookingPlaces } from "./bookingAssistantPlaces";
import { todayInMyDoc } from "./time";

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
      afterExclusive: true,
    });
  });

  it("honors date ranges, latest time, next week and exact time", () => {
    expect(parseBookingRequest("УЗИ с 2026-12-12 по 2026-12-14 до 11:00", places, today)).toEqual({
      serviceTerms: ["узи"],
      from: "2026-12-12",
      to: "2026-12-14",
      before: "11:00",
      beforeExclusive: true,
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

describe("assistant quality samples", () => {
  for (const [part, data] of Object.entries({ development, holdout })) {
    for (const [language, input, expected] of data.booking) {
      if (typeof input !== "string" || typeof language !== "string") {
        throw new Error("Booking fixture input and language must be strings");
      }
      it(`${part} ${language}: ${input}`, () => {
        expect(parseBookingRequest(input, data.placeNames, data.today)).toEqual(expected);
      });
    }
  }
});

describe("assistant constraints downstream", () => {
  it("keeps exclusions out of windows and the waitlist period", () => {
    const result = parseBookingRequest("Терапевт не в понедельник и четверг", [], "2026-12-11");
    expect(result).toMatchObject({ excludedWeekdays: [1, 4] });
    if (typeof result === "string") throw new Error(result);
    expect(assistantWaitingRange(result)).toEqual({ from: "2026-12-11", to: "2026-12-13" });
    expect(
      filterAssistantStarts({ date: "2026-12-14", times: [{ time: "10:00" }] }, result),
    ).toEqual([]);
    expect(
      filterAssistantStarts({ date: "2026-12-32", times: [{ time: "25:00" }] }, result),
    ).toEqual([]);
  });

  it("starts a new calendar day at 19:00 UTC", () => {
    const projectToday = todayInMyDoc(new Date("2026-12-11T19:01:00Z"));
    expect(parseBookingRequest("Терапевт завтра", [], projectToday)).toMatchObject({
      from: "2026-12-13",
      to: "2026-12-13",
    });
  });

  it("uses catalog branches instead of the active branch when the user names another", () => {
    const branch = (id: number, name: string) => ({ id, name, shortName: name, address: null });
    const clinics = [
      { id: "alpha", name: "«Альфа»", branches: [branch(101, "Центр"), branch(102, "Северный")] },
      { id: "beta", name: "«Бета»", branches: [branch(201, "Главный")] },
    ];
    const resolve = (request: string) => resolveBookingPlaces(request, clinics, "alpha", 101);
    expect(resolve("Терапевт в Северном").places.map((place) => place.branch.id)).toEqual([102]);
    expect(resolve("УЗИ в Бете").places.map((place) => place.branch.id)).toEqual([201]);
    expect(
      resolve("Терапевт в Центре или в Северном").places.map((place) => place.branch.id),
    ).toEqual([101, 102]);
    expect(resolve("Терапевт в Бете, филиал Центр")).toMatchObject({
      needsClarification: true,
      places: [],
    });
    expect(resolve("Терапевт в филиале Восточный")).toMatchObject({
      needsClarification: true,
      places: [],
    });
    expect(
      parseBookingRequest(
        "Терапевт в Центре или в Северном",
        resolve("в Центре или в Северном").names,
      ),
    ).toMatchObject({ serviceTerms: ["терапевт"] });
  });
});
