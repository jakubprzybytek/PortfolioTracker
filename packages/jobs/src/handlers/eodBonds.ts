// Evening job for the foreign government bonds at IBKR (venue FOREIGN-MIX): the day's close of every bond listed in
// Frankfurt (Börse Frankfurt, trading ends 17:30), stored under XFRA, then each bond's composite series rebuilt over
// the last two weeks, before the 22:30 valuation. IBKR's marks arrive the next morning (eod-ibkr) and fill the days
// Frankfurt has no close for. A bond Frankfurt fails for fails the run only once its composite price is stale.

import { addDays, daysBetween, FOREIGN_MIX_VENUE, type IsoDate, today } from "@portfolio/core";
import { queueValuation, repo, runJob } from "../lib/context.ts";
import {
  foreignMixInstruments,
  frankfurtInstruments,
  ingestFrankfurt,
  rebuildForeignMix,
} from "../lib/foreignMixJobs.ts";

/**
 * Days a bond's latest price may lag the run's day while Frankfurt fails: IBKR's mark of the last US business day
 * arrives the next morning (Tuesday evening: Friday's, after a US holiday Monday).
 */
export const MAX_LAG_DAYS = 4;
/** Days of the composite series rebuilt every run (a late close, or IBKR's marks of the last days). */
export const REBUILD_DAYS = 14;

/** Whether a bond whose Frankfurt call failed still has a recent enough price (IBKR's, or an earlier close). */
export function coveredDespiteFailure(latest: IsoDate | undefined, day: IsoDate): boolean {
  return !!latest && daysBetween(latest, day) <= MAX_LAG_DAYS;
}

export async function handler(event: { date?: IsoDate } = {}) {
  return runJob("eod-bonds", async () => {
    const all = await repo.listInstruments();
    const mixed = foreignMixInstruments(all);
    if (mixed.length === 0) return { itemsWritten: 0, idle: true, note: "no foreign bonds" };
    const day = event.date ?? today();
    let itemsWritten = 0;
    const failed: string[] = [];
    const covered: string[] = [];
    const frankfurt = new Set(frankfurtInstruments(all).map((i) => i.isin));
    for (const inst of mixed.filter((i) => frankfurt.has(i.isin))) {
      try {
        itemsWritten += (await ingestFrankfurt(inst)).rows;
      } catch (err) {
        const latest = (await repo.latestPrice(inst.isin, FOREIGN_MIX_VENUE, day))?.date;
        const line = `${inst.code}: ${(err as Error).message}`;
        if (coveredDespiteFailure(latest, day)) covered.push(`${line} (latest price ${latest})`);
        else failed.push(`${line} (latest price ${latest ?? "none"})`);
      }
    }
    // Every composite bond, Frankfurt's or not: its series follows whatever its venues hold now.
    const disagreements: string[] = [];
    let firstChanged: IsoDate | undefined;
    // Only Frankfurt's prices count as written: a dead source shows (watchdog) even while IBKR's marks fill the series.
    let mixWritten = 0;
    for (const inst of mixed) {
      const r = await rebuildForeignMix(inst, addDays(day, -REBUILD_DAYS), day);
      mixWritten += r.written;
      disagreements.push(...r.disagreements.map((d) => `${inst.code} ${d}`));
      if (r.firstChanged && (!firstChanged || r.firstChanged < firstChanged)) firstChanged = r.firstChanged;
    }
    // Today is valued at 22:30; an earlier day that changed (a close arriving late) is revalued now.
    if (firstChanged && firstChanged < day) await queueValuation({ reason: "foreign bond prices", from: firstChanged });
    // A stale bond marks the run failed (Dashboard banner, alert); the other bonds' prices are written anyway.
    if (failed.length)
      throw new Error(`${failed.length}/${frankfurt.size} bonds failed: ${[...failed, ...covered].join("; ")}`);
    const note = [
      `${mixed.length} bonds, ${frankfurt.size} from Börse Frankfurt; ${mixWritten} days of the composite series changed`,
      ...(covered.length
        ? [`Börse Frankfurt failed for ${covered.length}, the latest prices are recent: ${covered.join("; ")}`]
        : []),
      ...(disagreements.length ? [`venues disagree: ${disagreements.join("; ")}`] : []),
    ].join("; ");
    // No bond listed in Frankfurt (US T-bills only): nothing fetched, so the watchdog doesn't expect prices.
    return { itemsWritten, note, ...(frankfurt.size === 0 ? { idle: true } : {}) };
  });
}
