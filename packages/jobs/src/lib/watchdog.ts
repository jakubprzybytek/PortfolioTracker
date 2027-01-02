// What `runJob` can't see by itself: a run the function's timeout cut off (still "running"), a job that missed a
// scheduled slot (a schedule that no longer fires), and a price job that keeps finishing without a single new price (a
// source returning nothing). Pure: the handler reads the runs, this decides.

import type { JobRunItem } from "@portfolio/core";
import { formatSlot, lastSlot } from "./cron.ts";
import { JOBS, type JobName, RUNNING_LIMIT_MS } from "./jobs.ts";

/** A price job that wrote nothing at all over this long is flagged (a long weekend or holiday fits in it). */
export const NO_PRICES_HOURS = 120;
/** A slot counts as missed once this long has passed without a run (a run starts within seconds; retries take minutes). */
export const SLOT_GRACE_MS = 60 * 60_000;

/** The job's latest slot that should have produced a run by `now` (any of its schedules), or undefined. */
export function expectedSlot(schedules: Record<string, string>, now: Date): Date | undefined {
  const before = new Date(now.getTime() - SLOT_GRACE_MS);
  const slots = Object.values(schedules).flatMap((cron) => lastSlot(cron, before) ?? []);
  return slots.length ? new Date(Math.max(...slots.map((d) => d.getTime()))) : undefined;
}

/**
 * One line per problem found; empty when all is well. `runs`: each job's runs over the last NO_PRICES_HOURS, newest
 * first. `firstSeen`: when the watchdog first found a job without any run (a job just added): it is reported only
 * once a slot after that has passed, so a job added after its daily slot isn't reported before it had a chance to run.
 */
export function watchdogIssues(
  runs: Map<JobName, JobRunItem[]>,
  latest: Map<JobName, JobRunItem | undefined>,
  now: Date,
  firstSeen: Map<JobName, string> = new Map(),
): string[] {
  const issues: string[] = [];
  for (const [job, cfg] of Object.entries(JOBS) as [JobName, (typeof JOBS)[JobName]][]) {
    const recent = runs.get(job) ?? [];
    for (const r of recent)
      if (r.status === "running" && now.getTime() - Date.parse(r.startedAt) > RUNNING_LIMIT_MS)
        issues.push(`${job}: the run started ${r.startedAt} never finished (timed out?)`);
    if (job === "watchdog") continue; // this run is about to be recorded
    const last = latest.get(job);
    const slot = "schedules" in cfg ? expectedSlot(cfg.schedules, now) : undefined;
    if (slot) {
      if (!last) {
        const seen = firstSeen.get(job);
        if (!("optional" in cfg) && seen && Date.parse(seen) < slot.getTime())
          issues.push(
            `${job}: has never run (its ${formatSlot(slot)} slot passed; added by ${formatSlot(new Date(seen))})`,
          );
      } else if (Date.parse(last.startedAt) < slot.getTime())
        issues.push(
          `${job}: no run for its ${formatSlot(slot)} slot (last run ${formatSlot(new Date(last.startedAt))})`,
        );
    }
    // Runs with nothing to do (no instrument of the kind on this stage) don't count.
    const worked = recent.filter((r) => r.status === "ok" && !r.idle);
    if ("prices" in cfg && worked.length > 0 && !worked.some((r) => (r.itemsWritten ?? 0) > 0))
      issues.push(`${job}: no new prices in ${NO_PRICES_HOURS} h (${worked.length} runs)`);
  }
  return issues;
}
