import { describe, expect, it } from "vitest";
import { parseBookingDates } from "./bookingAssistantDates";

const today = "2026-12-15";

describe("day words with common typos (independent Infinity set, 15 Dec)", () => {
  it.each([
    ["терапевт сегодя после 11:00", "2026-12-15"],
    ["кардиолог седня", "2026-12-15"],
    ["педиатр завтро", "2026-12-16"],
    ["невролог зафтра утром", "2026-12-16"],
    ["кардиолог бугин", "2026-12-15"],
    ["дәрігер ертен", "2026-12-16"],
    ["терапевт послезавтро", "2026-12-17"],
  ])("%s → %s", (text, day) => {
    expect(parseBookingDates(text, today)).toMatchObject({ from: day, to: day });
  });

  it("does not read «завтрак» as tomorrow", () => {
    // No day word: the default week, not tomorrow alone.
    expect(parseBookingDates("можно ли завтрак перед анализом", today)).toMatchObject({
      from: "2026-12-15",
      to: "2026-12-21",
    });
  });
});
