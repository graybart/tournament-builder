import { describe, it, expect } from "vitest";
import { formatTime, utcToZonedInput, zonedToUtc } from "./time";

describe("time zones", () => {
  it("converts Eastern local time to UTC across DST", () => {
    expect(zonedToUtc("2026-10-17T08:00", "America/New_York").toISOString()).toBe("2026-10-17T12:00:00.000Z"); // EDT
    expect(zonedToUtc("2026-12-05T08:00", "America/New_York").toISOString()).toBe("2026-12-05T13:00:00.000Z"); // EST
  });

  it("round-trips through the input format", () => {
    const d = zonedToUtc("2026-10-17T08:30", "America/New_York");
    expect(utcToZonedInput(d, "America/New_York")).toBe("2026-10-17T08:30");
  });

  it("formats in the tournament time zone", () => {
    expect(formatTime(new Date("2026-10-17T12:50:00Z"), "America/New_York")).toBe("8:50 AM");
    expect(formatTime(null, "America/New_York")).toBe("TBD");
  });
});
