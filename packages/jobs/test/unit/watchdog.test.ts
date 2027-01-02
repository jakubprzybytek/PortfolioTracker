import type { JobRunItem } from "@portfolio/core";
import { describe, expect, it } from "vitest";
import { parseCron } from "../../src/lib/cron.ts";
import { JOB_NAMES, JOBS, type JobName, jobTable } from "../../src/lib/jobs.ts";
import { expectedSlot, watchdogIssues } from "../../src/lib/watchdog.ts";

const NOW = new Date("2026-10-29T08:45:00Z");
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const run = (job: string, h: number, r: Partial<JobRunItem> = {}): JobRunItem => ({
  PK: `JOB#${job}`,
  SK: `RUN#${ago(h)}`,
  job,
  startedAt: ago(h),
  finishedAt: ago(h),
  status: "ok",
  itemsWritten: 3,
  ttl: 0,
  ...r,
});

/** Every job ran fine an hour ago, wrote something; then `change` applied. */
function check(change: (runs: Map<JobName, JobRunItem[]>) => void, firstSeen = new Map<JobName, string>()) {
  const runs = new Map(JOB_NAMES.map((j) => [j, [run(j, 1)]] as [JobName, JobRunItem[]]));
  change(runs);
  const latest = new Map(JOB_NAMES.map((j) => [j, runs.get(j)![0]] as [JobName, JobRunItem | undefined]));
  return watchdogIssues(runs, latest, NOW, firstSeen);
}

describe("watchdog", () => {
  it("all fine: nothing to say", () => {
    expect(check(() => {})).toEqual([]);
  });

  it("a run still marked running after 20 minutes timed out; one just started is fine", () => {
    expect(
      check((r) => r.set("valuation", [run("valuation", 0.1, { status: "running", finishedAt: undefined })])),
    ).toEqual([]);
    expect(
      check((r) => r.set("valuation", [run("valuation", 1, { status: "running", finishedAt: undefined })])),
    ).toEqual([`valuation: the run started ${ago(1)} never finished (timed out?)`]);
  });

  // NOW is Thursday 2026-10-29 09:45 in Warsaw (CET); every job's runs in `check` started at 08:45.
  it("a scheduled job that missed its last slot; on-demand ones never", () => {
    // valuation's 07:30 slot this morning passed without a run.
    expect(check((r) => r.set("valuation", [run("valuation", 50)]))).toEqual([
      "valuation: no run for its 2026-10-29 07:30 slot (last run 2026-10-27 07:45)",
    ]);
    expect(check((r) => r.set("import", [run("import", 2000)]))).toEqual([]);
  });

  it("a slot counts as missed only an hour after it", () => {
    // catalyst-terms runs at 09:30: at 10:00 its slot is half an hour old, so yesterday's is the one expected.
    expect(expectedSlot({ CatalystTerms: "cron(30 9 ? * MON-FRI *)" }, new Date("2026-10-29T09:00:00Z"))).toEqual(
      new Date("2026-10-28T08:30:00Z"),
    );
    expect(expectedSlot({ CatalystTerms: "cron(30 9 ? * MON-FRI *)" }, new Date("2026-10-29T09:31:00Z"))).toEqual(
      new Date("2026-10-29T08:30:00Z"),
    );
    // Of several schedules, the latest slot.
    expect(expectedSlot({ EodEtf: "cron(0 19 ? * MON-FRI *)", RecheckEtf: "cron(0 7 ? * TUE-SAT *)" }, NOW)).toEqual(
      new Date("2026-10-29T06:00:00Z"),
    );
  });

  it("a job that never ran, once a slot passed after the watchdog first saw it; never an optional one (IBKR, only where its token is)", () => {
    const seen = new Map<JobName, string>([["coupons", "2026-10-27T08:00:00Z"]]);
    expect(check((r) => r.set("coupons", []), seen)).toEqual([
      "coupons: has never run (its 2026-10-28 09:00 slot passed; added by 2026-10-27 09:00)",
    ]);
    expect(check((r) => r.set("coupons", []))).toEqual([]); // seen for the first time now
    expect(check((r) => r.set("eod-ibkr", []), new Map([["eod-ibkr", "2026-10-01T08:00:00Z"]]))).toEqual([]);
  });

  it("a job added after its daily slot isn't reported before it had a chance to run", () => {
    // catalyst-exits runs at 10:00 on weekdays; added Wednesday at 12:00: Thursday 09:45's watchdog keeps quiet.
    expect(check((r) => r.set("catalyst-exits", []), new Map([["catalyst-exits", "2026-10-28T11:00:00Z"]]))).toEqual(
      [],
    );
    // Added at 09:00, before Wednesday's slot, which then passed without a run.
    expect(check((r) => r.set("catalyst-exits", []), new Map([["catalyst-exits", "2026-10-28T08:00:00Z"]]))).toEqual([
      "catalyst-exits: has never run (its 2026-10-28 10:00 slot passed; added by 2026-10-28 09:00)",
    ]);
  });

  it("a price job whose runs all wrote nothing", () => {
    expect(
      check((r) => r.set("eod-etf", [run("eod-etf", 1, { itemsWritten: 0 }), run("eod-etf", 13, { itemsWritten: 0 })])),
    ).toEqual(["eod-etf: no new prices in 120 h (2 runs)"]);
    expect(check((r) => r.set("eod-etf", [run("eod-etf", 1, { itemsWritten: 0 }), run("eod-etf", 13)]))).toEqual([]);
    expect(check((r) => r.set("quality", [run("quality", 1, { itemsWritten: 0 })]))).toEqual([]); // not a price job
    expect(check((r) => r.set("eod-bonds", [run("eod-bonds", 1, { itemsWritten: 0, idle: true })]))).toEqual([]); // nothing to price
  });
});

describe("jobs' schedules", () => {
  it("are all cron expressions the watchdog understands", () => {
    for (const job of JOB_NAMES)
      for (const cron of Object.values((JOBS[job] as { schedules?: Record<string, string> }).schedules ?? {}))
        expect(() => parseCron(cron)).not.toThrow();
  });
});

describe("jobTable", () => {
  it("keeps PT's job runs in market and the Catalyst module's in its own table", () => {
    for (const job of JOB_NAMES)
      expect([job, jobTable(job)]).toEqual([job, job.startsWith("catalyst-") ? "catalyst" : "market"]);
  });
});
