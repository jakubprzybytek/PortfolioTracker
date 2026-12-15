// Daily job for IBKR's mark prices (Flex Web Service): the last two weeks of every instrument priced from IBKR (venue
// IBKR) and of every foreign bond of the composite venue (FOREIGN-MIX), under the venue IBKR, so a missed day fills
// itself in; then the composite series of those bonds is rebuilt over the same days (IBKR's mark fills a day the
// exchanges have no close for). Also lists positions at IBKR the app doesn't know.
// Runs before the morning valuation, which picks the prices up; an earlier day that changed is revalued.

import { addDays, today, type IsoDate } from "@portfolio/core";
import { queueValuation, repo, runJob } from "../lib/context.ts";
import { foreignMixInstruments, rebuildForeignMix } from "../lib/foreignMixJobs.ts";
import { flexToken } from "../lib/ibkrFlex.ts";
import { ibkrInstruments, loadStatement, storeIbkrPrices, unknownPositions } from "../lib/ibkrJobs.ts";

const LOOKBACK_DAYS = 14;

export async function handler(event: { date?: IsoDate } = {}) {
  return runJob("eod-ibkr", async () => {
    if (!flexToken()) return { itemsWritten: 0, idle: true, note: "no IBKR Flex token on this stage" };
    const instruments = await repo.listInstruments();
    const day = event.date ?? today();
    const to = addDays(day, -1); // IBKR's statements end with the last business day
    const statement = await loadStatement(addDays(day, -LOOKBACK_DAYS), to, day);
    const tracked = ibkrInstruments(instruments);
    const written = await storeIbkrPrices(tracked, statement);
    const itemsWritten = [...written.values()].reduce((a, b) => a + b, 0);
    const missing = tracked.filter((i) => !written.get(i.isin)).map((i) => i.code);
    const unknown = unknownPositions(instruments, statement);

    const disagreements: string[] = [];
    let mixChanged = 0;
    let firstChanged: IsoDate | undefined;
    for (const inst of foreignMixInstruments(instruments)) {
      const r = await rebuildForeignMix(inst, statement.from, day);
      mixChanged += r.written + r.removed;
      disagreements.push(...r.disagreements.map((d) => `${inst.code} ${d}`));
      if (r.firstChanged && (!firstChanged || r.firstChanged < firstChanged)) firstChanged = r.firstChanged;
    }
    if (firstChanged && firstChanged < day) await queueValuation({ reason: "IBKR prices", from: firstChanged });

    const note = [
      `${tracked.length} instruments priced from IBKR, ${itemsWritten} prices ${statement.from} – ${statement.to}`,
      ...(missing.length ? [`no IBKR price for ${missing.join(", ")}`] : []),
      ...(unknown.length ? unknown : [`${statement.open.length} positions checked`]),
      ...(mixChanged ? [`${mixChanged} days of the foreign bonds' composite series changed`] : []),
      ...(disagreements.length ? [`venues disagree: ${disagreements.join("; ")}`] : []),
    ].join("; ");
    return { itemsWritten, note };
  });
}
