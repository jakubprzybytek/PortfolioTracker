// Daily check of the job runs (lib/watchdog.ts). Problems fail the run, so `runJob` e-mails them (once, when the
// watchdog starts failing, and again when all is well). A CloudWatch alarm watches the watchdog itself.

import { JOB_NAMES, JOBS, type JobName } from "../lib/jobs.ts";
import { jobRuns, runJob } from "../lib/context.ts";
import { NO_PRICES_HOURS, watchdogIssues } from "../lib/watchdog.ts";

export async function handler() {
  return runJob("watchdog", async () => {
    const now = new Date();
    const since = new Date(now.getTime() - NO_PRICES_HOURS * 3_600_000).toISOString();
    const [runs, latest] = await Promise.all([
      Promise.all(JOB_NAMES.map(async (j) => [j, await jobRuns(j).recent(j, since)] as const)),
      Promise.all(JOB_NAMES.map(async (j) => [j, await jobRuns(j).latest(j)] as const)),
    ]);
    // Scheduled jobs without any run (just added): when the watchdog first saw them so; only a slot after that counts.
    const neverRun = latest.filter(([j, last]) => !last && j !== "watchdog" && "schedules" in JOBS[j] && !("optional" in JOBS[j])).map(([j]) => j);
    const firstSeen = await Promise.all(neverRun.map(async (j) => [j, await jobRuns("watchdog").firstSeen(j, now.getTime())] as [JobName, string]));
    const issues = watchdogIssues(new Map(runs), new Map(latest), now, new Map(firstSeen));
    if (issues.length) throw new Error(issues.join("; "));
    return { itemsWritten: 0, note: `${JOB_NAMES.length} jobs checked, all fine` };
  });
}
