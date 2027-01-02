// Foreign bonds at IBKR (venue FOREIGN-MIX, core/prices/foreignMix.ts), shared by eod-bonds, eod-ibkr, the backfill
// and live prices: Börse Frankfurt's prices under XFRA, and the rebuild of the composite series from the venues.

import {
  FOREIGN_MIX_PRIORITY,
  FOREIGN_MIX_VENUE,
  foreignMixChanges,
  foreignMixPrices,
  type InstrumentItem,
  type IsoDate,
  type PriceItem,
} from "@portfolio/core";
import { BOERSE_FRANKFURT_SOURCE_ID, type FrankfurtPrice, fetchFrankfurtPrice } from "./boerseFrankfurt.ts";
import { repo } from "./context.ts";

export const FRANKFURT_VENUE = "XFRA";

/** Active foreign bonds priced through the composite venue. */
export function foreignMixInstruments(instruments: InstrumentItem[]): InstrumentItem[] {
  return instruments.filter((i) => i.active && i.venue === FOREIGN_MIX_VENUE);
}

/** Those of them listed in Frankfurt (sourceIds["boerse-frankfurt"]: the exchange's MIC, XFRA). */
export function frankfurtInstruments(instruments: InstrumentItem[]): InstrumentItem[] {
  return foreignMixInstruments(instruments).filter((i) => i.sourceIds[BOERSE_FRANKFURT_SOURCE_ID]);
}

/** Börse Frankfurt's price as a price item of XFRA: final once the day's trading has ended. */
export function frankfurtPriceItem(
  inst: Pick<InstrumentItem, "isin" | "currency">,
  p: FrankfurtPrice,
  fetchedAt: string,
): PriceItem {
  return {
    PK: `INST#${inst.isin}`,
    SK: `PX#${FRANKFURT_VENUE}#${p.date}`,
    isin: inst.isin,
    venue: FRANKFURT_VENUE,
    date: p.date,
    open: null,
    high: p.high,
    low: p.low,
    close: p.close,
    volume: p.volume,
    trades: 0,
    turnover: 0,
    traded: p.volume > 0,
    ...(p.volume > 0 ? { lastTradeDate: p.date } : {}),
    ...(p.closed ? {} : { quoteTime: p.time }),
    currency: inst.currency,
    source: BOERSE_FRANKFURT_SOURCE_ID,
    fetchedAt,
    status: p.closed ? "final" : "provisional",
  };
}

/**
 * The bond's last price in Frankfurt, stored under XFRA (a provisional one never over a final close). Returns the
 * day it is for (undefined: no price) and the rows written.
 */
export async function ingestFrankfurt(
  inst: InstrumentItem,
  now = new Date(),
): Promise<{ date?: IsoDate; rows: number }> {
  const mic = inst.sourceIds[BOERSE_FRANKFURT_SOURCE_ID]!;
  const price = await fetchFrankfurtPrice(inst.isin, mic, now);
  if (!price) throw new Error(`Börse Frankfurt has no price for ${inst.isin} on ${mic}`);
  if (price.currency !== inst.currency)
    throw new Error(`Börse Frankfurt ${inst.isin}: quoted in ${price.currency}, the instrument in ${inst.currency}`);
  const item = frankfurtPriceItem(inst, price, now.toISOString());
  if (item.status === "provisional") {
    const stored = (await repo.queryPrices(inst.isin, FRANKFURT_VENUE, price.date, price.date))[0];
    if (stored?.status === "final") return { date: price.date, rows: 0 };
  }
  return { date: price.date, rows: await repo.putPrices([item]) };
}

export interface MixRebuild {
  written: number;
  removed: number;
  /** The first day whose composite price changed (to revalue from). */
  firstChanged?: IsoDate;
  disagreements: string[];
}

/** Rebuilds the bond's composite series over [from, to] from its venues' rows: writes only the days that change. */
export async function rebuildForeignMix(inst: InstrumentItem, from: IsoDate, to: IsoDate): Promise<MixRebuild> {
  const rows = (await Promise.all(FOREIGN_MIX_PRIORITY.map((v) => repo.queryPrices(inst.isin, v, from, to)))).flat();
  const { prices, disagreements } = foreignMixPrices(rows);
  const stored = await repo.queryPrices(inst.isin, FOREIGN_MIX_VENUE, from, to);
  const { put, remove } = foreignMixChanges(stored, prices);
  const written = put.length ? await repo.putPrices(put) : 0;
  for (const d of remove) await repo.deletePrice(inst.isin, FOREIGN_MIX_VENUE, d);
  const changed = [...put.map((p) => p.date), ...remove].sort();
  return { written, removed: remove.length, ...(changed[0] ? { firstChanged: changed[0] } : {}), disagreements };
}
