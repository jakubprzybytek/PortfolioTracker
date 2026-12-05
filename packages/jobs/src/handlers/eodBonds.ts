// Daily job for the foreign government bonds at IBKR (onvista, Börse Stuttgart): the last two weeks of closes and
// today's quote of every tracked bond, so a missed day fills itself in. A bond onvista fails for fails the run only once
// its latest price is stale: eod-ibkr fills the days without a close from IBKR's marks the next morning.

import { daysBetween, today, type IsoDate } from "@portfolio/core";
import { repo, runJob } from "../lib/context.ts";
import { ingestOnvistaRecent, onvistaInstruments } from "../lib/onvistaJobs.ts";

const LOOKBACK_DAYS = 14;
/**
 * Days a bond's latest price may lag the run's day while onvista fails: IBKR's mark of the last US business day arrives
 * the next morning (Tuesday evening: Friday's, after a US holiday Monday).
 */
export const MAX_LAG_DAYS = 4;

/** Whether a bond whose onvista call failed still has a recent enough price (from IBKR, or an earlier onvista run). */
export function coveredDespiteFailure(latest: IsoDate | undefined, day: IsoDate): boolean {
  return !!latest && daysBetween(latest, day) <= MAX_LAG_DAYS;
}

export async function handler(event: { date?: IsoDate } = {}) {
  return runJob("eod-bonds", async () => {
    const tracked = onvistaInstruments(await repo.listInstruments());
    if (tracked.length === 0) return { itemsWritten: 0, idle: true, note: "no foreign bonds" };
    const day = event.date ?? today();
    let itemsWritten = 0;
    const failed: string[] = [];
    const covered: string[] = [];
    for (const inst of tracked) {
      try {
        itemsWritten += await ingestOnvistaRecent(inst, day, LOOKBACK_DAYS);
      } catch (err) {
        const latest = (await repo.latestPrice(inst.isin, inst.venue, day))?.date;
        const line = `${inst.code}: ${(err as Error).message}`;
        if (coveredDespiteFailure(latest, day)) covered.push(`${line} (latest price ${latest})`);
        else failed.push(`${line} (latest price ${latest ?? "none"})`);
      }
    }
    // A stale bond marks the run failed (Dashboard banner, alert); the other bonds' prices are written anyway.
    if (failed.length) throw new Error(`${failed.length}/${tracked.length} bonds failed: ${[...failed, ...covered].join("; ")}`);
    const note = covered.length ? `${tracked.length} bonds; onvista failed for ${covered.length}, IBKR's marks cover them: ${covered.join("; ")}` : `${tracked.length} bonds`;
    return { itemsWritten, note };
  });
}
