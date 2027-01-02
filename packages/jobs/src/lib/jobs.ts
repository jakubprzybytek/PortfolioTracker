// Every job that records its runs (`runJob`), with its schedules (the watchdog expects a run after each slot) and the
// table its runs are kept in. The Status page lists the same jobs, so a new job shows there once
// it's added here.

/** Tables that keep job runs: `market` for PT's jobs, `catalyst` for the Catalyst module's (docs/catalyst.md). */
export type JobTable = "market" | "catalyst";

/**
 * Each scheduled job's EventBridge schedules (Warsaw time), by the CronV2's name in sst.config.ts and infra/catalyst.ts,
 * which take them from here. The watchdog expects a run once a slot has passed (lib/watchdog.ts). `prices`: the job
 * writes prices, and is flagged when it writes none for days. `optional`: only on stages with its secret. None: started
 * on demand (or from a queue).
 */
export const JOBS = {
  // GPW publishes the day's archive file some time after 18:30: two evening runs before the 22:30 valuation.
  "eod-gpw": {
    prices: true,
    schedules: { EodGpw: "cron(30 20 ? * MON-FRI *)", EodGpwLate: "cron(0 22 ? * MON-FRI *)" },
  },
  "eod-gpw-recheck": { schedules: { RecheckGpw: "cron(15 7 ? * TUE-SAT *)" } },
  "eod-etf": { prices: true, schedules: { EodEtf: "cron(0 19 ? * MON-FRI *)", RecheckEtf: "cron(0 7 ? * TUE-SAT *)" } },
  "eod-catalyst": {
    prices: true,
    schedules: { EodCatalyst: "cron(30 19 ? * MON-FRI *)", RecheckCatalyst: "cron(0 8 ? * TUE-SAT *)" },
  },
  "eod-bonds": { prices: true, schedules: { EodBonds: "cron(10 22 ? * MON-FRI *)" } },
  // Only where the IbkrFlexToken secret is (dev, prod).
  "eod-ibkr": { prices: true, optional: true, schedules: { EodIbkr: "cron(5 7 ? * TUE-SAT *)" } },
  benchmarks: {
    prices: true,
    schedules: { Benchmarks: "cron(5 22 ? * MON-FRI *)", RecheckBenchmarks: "cron(20 7 ? * TUE-SAT *)" },
  },
  quality: { schedules: { Quality: "cron(30 8 ? * TUE-SAT *)" } },
  coupons: { schedules: { Coupons: "cron(0 9 ? * MON-FRI *)" } },
  fx: { schedules: { FxNoon: "cron(30 12 ? * MON-FRI *)", FxAfternoon: "cron(30 16 ? * MON-FRI *)" } },
  valuation: {
    schedules: { ValuationEvening: "cron(30 22 ? * MON-FRI *)", ValuationMorning: "cron(30 7 ? * SUN,TUE-SAT *)" },
  },
  monthly: { schedules: { Monthly: "cron(0 10 16 * ? *)" } },
  export: { schedules: { Export: "cron(0 4 1 * ? *)" } },
  watchdog: { schedules: { WatchdogDaily: "cron(45 8 * * ? *)" } },
  live: {},
  backfill: {},
  import: {},
  // The Catalyst module: the daily file (evenings, morning recheck); requests from its queue (metrics, backfill).
  "catalyst-daily": {
    prices: true,
    table: "catalyst",
    schedules: { CatalystDaily: "cron(0 21 ? * MON-FRI *)", CatalystRecheck: "cron(0 8 ? * TUE-SAT *)" },
  },
  "catalyst-quotes": {
    prices: true,
    table: "catalyst",
    schedules: { CatalystQuotes: "cron(20 17 ? * MON-FRI *)", CatalystQuotesAm: "cron(45 7 ? * TUE-SAT *)" },
  },
  "catalyst-terms": { table: "catalyst", schedules: { CatalystTerms: "cron(30 9 ? * MON-FRI *)" } },
  "catalyst-exits": { table: "catalyst", schedules: { CatalystExits: "cron(0 10 ? * MON-FRI *)" } },
  "catalyst-export": { table: "catalyst", schedules: { CatalystExport: "cron(30 4 1 * ? *)" } },
  "catalyst-report": { table: "catalyst", schedules: { CatalystReport: "cron(30 10 ? * MON-FRI *)" } },
  "catalyst-metrics": { table: "catalyst" },
  "catalyst-backfill": { table: "catalyst" },
  "catalyst-premiums": { table: "catalyst" },
} satisfies Record<
  string,
  { schedules?: Record<string, string>; prices?: boolean; optional?: boolean; table?: JobTable }
>;

export type JobName = keyof typeof JOBS;
export const JOB_NAMES = Object.keys(JOBS) as JobName[];

/** The table a job's runs are kept in (`market` unless the job says otherwise). */
export const jobTable = (job: JobName): JobTable => (JOBS[job] as { table?: JobTable }).table ?? "market";

/** A run still marked running after this long has timed out (no function runs longer than 15 minutes). */
export const RUNNING_LIMIT_MS = 20 * 60_000;
