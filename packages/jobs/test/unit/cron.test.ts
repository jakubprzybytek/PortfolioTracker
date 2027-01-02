import { describe, expect, it } from "vitest";
import { formatSlot, lastSlot, parseCron } from "../../src/lib/cron.ts";

describe("EventBridge schedules in Warsaw time", () => {
  it("the last slot at or before a moment, on the schedule's days only", () => {
    // Monday 2026-10-26 12:00 UTC: the morning valuation (Sun, Tue-Sat) last ran on Sunday.
    expect(lastSlot("cron(30 7 ? * SUN,TUE-SAT *)", new Date("2026-10-26T12:00:00Z"))).toEqual(
      new Date("2026-10-25T06:30:00Z"),
    );
    expect(lastSlot("cron(10 22 ? * MON-FRI *)", new Date("2026-12-14T21:10:00Z"))).toEqual(
      new Date("2026-12-14T21:10:00Z"),
    ); // at the slot itself
    expect(lastSlot("cron(10 22 ? * MON-FRI *)", new Date("2026-12-14T21:09:00Z"))).toEqual(
      new Date("2026-12-11T21:10:00Z"),
    ); // Friday's
  });

  it("follows summer time: Warsaw is UTC+2 until the last Sunday of October", () => {
    expect(lastSlot("cron(0 10 16 * ? *)", new Date("2026-10-29T08:45:00Z"))).toEqual(new Date("2026-10-16T08:00:00Z"));
    expect(lastSlot("cron(0 10 16 * ? *)", new Date("2026-11-20T08:45:00Z"))).toEqual(new Date("2026-11-16T09:00:00Z"));
    expect(lastSlot("cron(0 7 ? * * *)", new Date("2026-03-29T12:00:00Z"))).toEqual(new Date("2026-03-29T05:00:00Z")); // the day it starts
  });

  it("reads lists of minutes and hours, numbered days of the week (1 = Sunday)", () => {
    expect(lastSlot("cron(0,30 8,20 ? * 2 *)", new Date("2026-12-14T19:45:00Z"))).toEqual(
      new Date("2026-12-14T19:30:00Z"),
    );
  });

  it("refuses what it can't evaluate", () => {
    expect(() => parseCron("rate(5 minutes)")).toThrow();
    expect(() => parseCron("cron(0/5 * ? * * *)")).toThrow();
    expect(() => parseCron("cron(0 8 L * ? *)")).toThrow();
  });

  it("formats a slot as Warsaw wall-clock time", () => {
    expect(formatSlot(new Date("2026-12-14T21:10:00Z"))).toBe("2026-12-14 22:10");
  });
});
