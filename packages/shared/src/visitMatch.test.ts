import { describe, expect, it } from "vitest";
import type { VisitSummary } from "./api/patient";
import { visitForAppointment } from "./visitMatch";

const place = {
  clinicId: "alpha",
  clinicName: "Альфа",
  branchId: 1,
  branchName: "Центр",
  branchAddress: null,
  source: "mock" as const,
};
const doctor = { id: 7, name: "Врач", position: null };
const appointment = { id: 41, place, doctor };
const visit: VisitSummary = {
  id: 1,
  place,
  day: "2026-12-01",
  time: "10:30",
  doctor,
  sections: [],
};

describe("confirmed appointment links", () => {
  it("matches the exact appointment in the patient's scoped protocol list", () => {
    expect(visitForAppointment(appointment, [{ ...visit, appointmentId: 41 }])?.id).toBe(1);
  });

  it.each([
    { place: { ...place, branchId: 2 } },
    { place: { ...place, clinicId: "beta" } },
    { place: { ...place, source: "mydoc" as const } },
    { doctor: { ...doctor, id: 8 } },
    { appointmentId: 42 },
  ])("rejects a mismatched record even if remaining keys agree", (other) => {
    expect(
      visitForAppointment(appointment, [{ ...visit, appointmentId: 41, ...other }]),
    ).toBeNull();
  });

  it.each([
    visit,
    { ...visit, day: "2026-12-02" },
    { ...visit, time: "22:00" },
    { ...visit, time: "invalid" },
  ])("does not infer a missing journal identifier", (unlinked) => {
    expect(visitForAppointment(appointment, [unlinked])).toBeNull();
  });

  it("does not attach one protocol to two appointments of the same doctor on the same day", () => {
    const saved = { ...visit, appointmentId: 41 };
    expect(visitForAppointment(appointment, [saved])).toBe(saved);
    expect(visitForAppointment({ ...appointment, id: 42 }, [saved])).toBeNull();
  });

  it("allows a later publication with an exact link and refuses competing results", () => {
    const saved = { ...visit, appointmentId: 41, day: "2026-12-03" };
    expect(visitForAppointment(appointment, [visit, saved])).toBe(saved);
    expect(visitForAppointment(appointment, [saved, { ...saved, id: 2 }])).toBeNull();
  });

  it("returns null for empty results", () => {
    expect(visitForAppointment(appointment, [])).toBeNull();
  });
});
