// Daily check of the job runs (lib/watchdog.ts). Problems fail the run, so `runJob` e-mails them (once, when the
// watchdog starts failing, and again when all is well). A CloudWatch alarm watches the watchdog itself.

import { today } from "@portfolio/core";
import { sendAlert } from "../lib/alerts.ts";
import { jobRuns, runJob } from "../lib/context.ts";
import { tokenExpiry } from "../lib/ibkrToken.ts";
import { JOB_NAMES, JOBS, type JobName } from "../lib/jobs.ts";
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
    const neverRun = latest
      .filter(([j, last]) => !last && j !== "watchdog" && "schedules" in JOBS[j] && !("optional" in JOBS[j]))
      .map(([j]) => j);
    const firstSeen = await Promise.all(
      neverRun.map(async (j) => [j, await jobRuns("watchdog").firstSeen(j, now.getTime())] as [JobName, string]),
    );
    // Its own e-mail, not an issue (lib/ibkrToken.ts); once a day, so not again when a failed run is retried.
    const token = tokenExpiry(today());
    const watchdogRuns = runs.find(([j]) => j === "watchdog")?.[1] ?? [];
    const ranToday = watchdogRuns.some(
      (r) => r.status !== "running" && r.startedAt.slice(0, 10) === now.toISOString().slice(0, 10),
    );
    if (token.alert && !ranToday) await sendAlert(token.alert);
    const issues = watchdogIssues(new Map(runs), new Map(latest), now, new Map(firstSeen));
    if (issues.length) throw new Error(issues.join("; "));
    return {
      itemsWritten: 0,
      note: [`${JOB_NAMES.length} jobs checked, all fine`, ...(token.note ? [token.note] : [])].join("; "),
    };
  });
}
