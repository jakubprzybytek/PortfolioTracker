import { describe, expect, it } from "vitest";
import { gpwDaysToFetch } from "../../src/lib/gpwDays.ts";

describe("gpwDaysToFetch", () => {
  it("skips weekends and exchange holidays (11 November)", () => {
    // Mon 9 .. Thu 19 Nov 2026; nothing stored yet.
    expect(gpwDaysToFetch("2026-11-09", "2026-11-19", [new Set()], false)).toEqual([
      "2026-11-09",
      "2026-11-10",
      "2026-11-12",
      "2026-11-13",
      "2026-11-16",
      "2026-11-17",
      "2026-11-18",
      "2026-11-19",
    ]);
  });

  it("fetches only missing days plus today, and the day before on the final re-check", () => {
    const have = [new Set(["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"])];
    expect(gpwDaysToFetch("2026-11-16", "2026-11-19", have, false)).toEqual(["2026-11-19"]);
    expect(gpwDaysToFetch("2026-11-16", "2026-11-19", have, true)).toEqual(["2026-11-18", "2026-11-19"]);
  });

  it("has nothing to fetch over Christmas (24-26 Dec closed)", () => {
    expect(gpwDaysToFetch("2026-12-24", "2026-12-27", [new Set()], false)).toEqual([]);
    expect(gpwDaysToFetch("2026-12-23", "2026-12-28", [new Set(["2026-12-23"])], false)).toEqual(["2026-12-28"]);
  });
});
