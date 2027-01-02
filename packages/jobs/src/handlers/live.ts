// Live prices on demand ("Refresh prices" in the app, POST /prices/refresh): the current quote of every instrument with
// an intraday source, stored as today's provisional price, then a revaluation of today. The evening jobs overwrite
// these with the day's close; a final price already stored for today is left alone.
//   - foreign bonds at IBKR (composite venue FOREIGN-MIX): Börse Frankfurt's last price, under XFRA, then the composite
//     series of today rebuilt
//   - ETFs: Yahoo, today's bar so far (about 15 minutes delayed)
//   - Catalyst corporate bonds and GPW treasury bonds: BiznesRadar quote page, the last trade (15 minutes delayed;
//     2 s between pages). Treasury bonds' daily source is GPW's end-of-day file; their page is under the same code.
// Each price keeps when the source set it (quoteTime), shown in the app. Not covered: retail bonds and hand-valued
// assets (no market).
// A source failing for one instrument is reported in the note; the run fails only when nothing could be fetched.

import { type InstrumentItem, type IsoDate, type PriceItem, today } from "@portfolio/core";
import { type BrBar, fetchQuotePage, parseQuotePage } from "../lib/biznesradar.ts";
import { BOERSE_FRANKFURT_SOURCE_ID, fetchFrankfurtPrice } from "../lib/boerseFrankfurt.ts";
import { BIZNESRADAR_SOURCE_ID, catalystInstruments } from "../lib/catalystJobs.ts";
import { queueValuation, repo, runJob } from "../lib/context.ts";
import { YAHOO_SOURCE_ID, yahooInstruments } from "../lib/etfJobs.ts";
import { FRANKFURT_VENUE, frankfurtInstruments, rebuildForeignMix } from "../lib/foreignMixJobs.ts";
import { GPW_SOURCE_ID, gpwInstruments } from "../lib/gpwJobs.ts";
import { fetchYahooDaily } from "../lib/yahoo.ts";

type Bar = BrBar;

/** The BiznesRadar page of a Catalyst bond, or of a treasury bond (its GPW code). */
const biznesradarCode = (inst: InstrumentItem) =>
  inst.sourceIds[BIZNESRADAR_SOURCE_ID] ?? inst.sourceIds[GPW_SOURCE_ID];

/**
 * Today's quote so far, or undefined when the market hasn't traded or quoted today. `venue`: where it is stored, when
 * not under the instrument's own venue (a foreign bond's exchange, not its composite series).
 */
async function quote(inst: InstrumentItem, day: IsoDate): Promise<{ bar?: Bar; source: string; venue?: string }> {
  if (inst.sourceIds[BOERSE_FRANKFURT_SOURCE_ID]) {
    const p = await fetchFrankfurtPrice(inst.isin, inst.sourceIds[BOERSE_FRANKFURT_SOURCE_ID]!);
    if (!p) throw new Error("no price on Börse Frankfurt");
    if (p.currency !== inst.currency) throw new Error(`Börse Frankfurt quotes it in ${p.currency}`);
    return {
      bar: p.date === day ? { ...p, open: null } : undefined,
      source: BOERSE_FRANKFURT_SOURCE_ID,
      venue: FRANKFURT_VENUE,
    };
  }
  if (inst.sourceIds[YAHOO_SOURCE_ID]) {
    const data = await fetchYahooDaily(inst.sourceIds[YAHOO_SOURCE_ID]!, day, day);
    if (data.currency !== inst.currency) throw new Error(`Yahoo quotes it in ${data.currency}`);
    const b = data.closes.find((x) => x.date === day);
    return { bar: b && { ...b, ...(data.lastTime ? { time: data.lastTime } : {}) }, source: YAHOO_SOURCE_ID };
  }
  const html = await fetchQuotePage(biznesradarCode(inst)!);
  const b = html ? parseQuotePage(html) : undefined;
  return { bar: b?.date === day ? b : undefined, source: BIZNESRADAR_SOURCE_ID };
}

export async function handler(event: { date?: IsoDate } = {}) {
  return runJob("live", async () => {
    const day = event.date ?? today();
    const all = await repo.listInstruments();
    const bonds = frankfurtInstruments(all);
    const etfs = yahooInstruments(all);
    const pages = [...catalystInstruments(all), ...gpwInstruments(all)];
    const tracked = [...new Set([...bonds, ...etfs, ...pages])];
    if (tracked.length === 0) return { itemsWritten: 0, idle: true, note: "no instruments with live quotes" };

    const fetchedAt = new Date().toISOString();
    const items: PriceItem[] = [];
    const failed: string[] = [];
    let notToday = 0;
    let final = 0;
    for (const inst of tracked) {
      try {
        const { bar, source, venue: quoteVenue } = await quote(inst, day);
        const venue = quoteVenue ?? inst.venue;
        if (!bar) {
          notToday++;
          continue;
        }
        const stored = (await repo.queryPrices(inst.isin, venue, day, day))[0];
        if (stored?.status === "final") {
          final++;
          continue;
        }
        items.push({
          PK: `INST#${inst.isin}`,
          SK: `PX#${venue}#${day}`,
          isin: inst.isin,
          venue,
          date: day,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
          trades: 0,
          turnover: 0,
          traded: bar.volume > 0,
          ...(bar.volume > 0 ? { lastTradeDate: day } : {}),
          ...(bar.time ? { quoteTime: bar.time } : {}),
          currency: inst.currency,
          source,
          fetchedAt,
          status: "provisional",
        });
      } catch (err) {
        failed.push(`${inst.code}: ${(err as Error).message}`);
      }
    }
    if (failed.length === tracked.length) throw new Error(`no quotes: ${failed.join("; ")}`);
    const itemsWritten = await repo.putPrices(items);
    // The foreign bonds' composite series picks today's Frankfurt price up (unless a better one is there).
    for (const inst of bonds.filter((b) => items.some((i) => i.isin === b.isin)))
      await rebuildForeignMix(inst, day, day);
    if (itemsWritten > 0) await queueValuation({ reason: "live prices", from: day });
    const notes = [
      `${itemsWritten} of ${tracked.length} prices updated`,
      ...(notToday ? [`${notToday} not traded today yet`] : []),
      ...(final ? [`${final} already closed`] : []),
      ...failed,
    ];
    return { itemsWritten, note: notes.join("; ") };
  });
}
