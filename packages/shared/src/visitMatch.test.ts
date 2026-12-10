import { describe, expect, it } from "vitest";
import type { VisitSummary } from "./api/patient";
import { visitForAppointment } from "./visitMatch";

const place = (clinicId: string) => ({
  clinicId,
  clinicName: clinicId,
  branchId: 1,
  branchName: "Центр",
  branchAddress: null,
  source: "mock" as const,
});
const doctor = (id: number) => ({ id, name: `Врач ${id}`, position: null });
const visit = (id: number, over: Partial<VisitSummary> = {}): VisitSummary => ({
  id,
  place: place("alpha"),
  day: "2026-12-01",
  time: "10:30",
  doctor: doctor(7),
  sections: [],
  ...over,
});
const appointment = {
  place: place("alpha"),
  day: "2026-12-01",
  timeFrom: "10:00",
  timeTo: "10:30",
  doctor: doctor(7),
};

describe("visitForAppointment", () => {
  it("links the protocol written by the same doctor on the same day in the same clinic", () => {
    expect(visitForAppointment(appointment, [visit(1)])?.id).toBe(1);
  });

  it("never links another clinic, another doctor or another day", () => {
    const others = [
      visit(1, { place: place("beta") }),
      visit(2, { doctor: doctor(8) }),
      visit(3, { day: "2026-12-02" }),
    ];
    expect(visitForAppointment(appointment, others)).toBeNull();
  });

  it("with two visits that day picks the one closest to the end of the appointment", () => {
    const morning = visit(1, { time: "09:20" });
    const right = visit(2, { time: "10:40" });
    const evening = visit(3, { time: "17:00" });
    expect(visitForAppointment(appointment, [morning, evening, right])?.id).toBe(2);
  });

  it("returns null when nothing is published yet", () => {
    expect(visitForAppointment(appointment, [])).toBeNull();
  });
});
