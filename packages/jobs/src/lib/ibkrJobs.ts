// IBKR's mark prices (Flex Web Service), shared by the daily job and the backfill. Stored under the venue IBKR, for
// the instruments priced from IBKR alone (venue IBKR, conid in sourceIds.ibkr) and for the foreign bonds of the
// composite venue (FOREIGN-MIX, core/prices/foreignMix.ts), where they fill the days the exchanges have no close for.

import {
  addDays,
  type FlexStatement,
  FOREIGN_MIX_VENUE,
  IBKR_SOURCE_ID,
  type InstrumentItem,
  type IsoDate,
  ibkrPrices,
  parseFlexStatement,
  tradeDayPrices,
} from "@portfolio/core";
import { archiveRaw, repo } from "./context.ts";
import { fetchFlexStatement, flexToken } from "./ibkrFlex.ts";

export { IBKR_SOURCE_ID };
export const IBKR_VENUE = "IBKR";
/** Flex statements cover at most 365 days. */
const MAX_DAYS = 365;

/** Instruments IBKR's marks are stored for: priced from IBKR alone, or foreign bonds of the composite venue. */
export function ibkrInstruments(instruments: InstrumentItem[]): InstrumentItem[] {
  return instruments.filter((i) => i.active && (i.sourceIds[IBKR_SOURCE_ID] || i.venue === FOREIGN_MIX_VENUE));
}

/** The instrument as IBKR's prices are stored for it: always under the venue IBKR. */
const asIbkr = <T extends Pick<InstrumentItem, "venue">>(inst: T): T => ({ ...inst, venue: IBKR_VENUE });

/** The statement for [from, to], kept in the raw archive. Throws on a stage without a token. */
export async function loadStatement(from: IsoDate, to: IsoDate, archiveDay: IsoDate): Promise<FlexStatement> {
  const token = flexToken();
  const queryId = process.env.IBKR_FLEX_QUERY_ID;
  if (!token || !queryId)
    throw new Error("IBKR Flex isn't set up on this stage (secret IbkrFlexToken, IBKR_FLEX_QUERY_ID)");
  const start = from < addDays(to, -MAX_DAYS + 1) ? addDays(to, -MAX_DAYS + 1) : from;
  const xml = await fetchFlexStatement({ token, queryId, from: start, to });
  await archiveRaw("ibkr-flex", archiveDay, `positions-${start}-${to}.xml`, new TextEncoder().encode(xml));
  return parseFlexStatement(xml);
}

/** Writes the IBKR prices of the given instruments found in the statement. Returns the rows written per instrument. */
export async function storeIbkrPrices(
  instruments: InstrumentItem[],
  statement: FlexStatement,
): Promise<Map<string, number>> {
  const fetchedAt = new Date().toISOString();
  const written = new Map<string, number>();
  for (const inst of instruments) {
    const items = ibkrPrices(asIbkr(inst), statement, fetchedAt);
    written.set(inst.isin, items.length ? await repo.putPrices(items) : 0);
  }
  return written;
}

/** The instrument's history from IBKR: from its first trade (at most a year back) to the last business day. */
export async function backfillIbkrHistory(inst: InstrumentItem, today: IsoDate) {
  const to = addDays(today, -1);
  const firstTrade = inst.pricePath?.[0]?.date;
  const from = firstTrade && firstTrade > addDays(to, -MAX_DAYS + 1) ? firstTrade : addDays(to, -MAX_DAYS + 1);
  const statement = await loadStatement(from, to, today);
  const fetchedAt = new Date().toISOString();
  const items = ibkrPrices(asIbkr(inst), statement, fetchedAt);
  if (items.length === 0)
    throw new Error(`IBKR has no prices for ${inst.isin} between ${from} and ${to} (not held then?)`);
  items.unshift(...tradeDayPrices(asIbkr(inst), items[0]!.date, fetchedAt));
  const rows = await repo.putPrices(items);
  return { from: items[0]!.date, to: items.at(-1)!.date, rows };
}

/** Positions at IBKR that the app doesn't know: one line each, for the job's note. (Prices are compared across venues by the composite series.) */
export function unknownPositions(instruments: InstrumentItem[], statement: FlexStatement): string[] {
  const known = new Set(instruments.map((i) => i.isin));
  return statement.open
    .filter((p) => !known.has(p.isin) && p.assetCategory !== "CASH")
    .map((p) => `${p.isin} (${p.description}) held at IBKR, not an instrument in the app`);
}
