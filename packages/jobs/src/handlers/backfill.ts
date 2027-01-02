// Backfills one instrument's history. Invoked with { isin } by the import Lambda for an instrument
// without a backfill status, or manually (see docs/backfill.md).

import { FOREIGN_MIX_VENUE, interpolatePricePath, type PriceItem, today } from "@portfolio/core";
import { BIZNESRADAR_SOURCE_ID, backfillBiznesradarHistory } from "../lib/catalystJobs.ts";
import { queueValuation, repo, runJob } from "../lib/context.ts";
import { syncCouponTerms } from "../lib/couponJobs.ts";
import { backfillYahooHistory, YAHOO_SOURCE_ID } from "../lib/etfJobs.ts";
import { rebuildForeignMix } from "../lib/foreignMixJobs.ts";
import { backfillGpwHistory, GPW_SOURCE_ID } from "../lib/gpwJobs.ts";
import { backfillIbkrHistory, IBKR_SOURCE_ID } from "../lib/ibkrJobs.ts";

export interface BackfillEvent {
  isin: string;
  /** Re-run the valuation afterwards (default true). */
  revalue?: boolean;
}

/** The source recorded in the backfill status of a foreign bond of the composite venue. */
export const FOREIGN_MIX_SOURCE = "foreign-mix";

export async function backfillInstrument(
  isin: string,
): Promise<{ status: string; rows?: number; from?: string; to?: string }> {
  const inst = await repo.getInstrument(isin);
  if (!inst) throw new Error(`Unknown instrument ${isin}`);

  if (inst.sourceIds[GPW_SOURCE_ID]) {
    await repo.putBackfillStatus({ isin, status: "running", source: GPW_SOURCE_ID });
    try {
      const result = await backfillGpwHistory(inst);
      await repo.putBackfillStatus({ isin, status: "done", source: GPW_SOURCE_ID, ...result });
      return { status: "done", ...result };
    } catch (err) {
      await repo.putBackfillStatus({
        isin,
        status: "failed",
        source: GPW_SOURCE_ID,
        note: String((err as Error).message),
      });
      throw err;
    }
  }

  if (inst.sourceIds[YAHOO_SOURCE_ID]) {
    await repo.putBackfillStatus({ isin, status: "running", source: YAHOO_SOURCE_ID });
    try {
      const result = await backfillYahooHistory(inst);
      await repo.putBackfillStatus({ isin, status: "done", source: YAHOO_SOURCE_ID, ...result });
      return { status: "done", ...result };
    } catch (err) {
      await repo.putBackfillStatus({
        isin,
        status: "failed",
        source: YAHOO_SOURCE_ID,
        note: String((err as Error).message),
      });
      throw err;
    }
  }

  if (inst.sourceIds[BIZNESRADAR_SOURCE_ID]) {
    await repo.putBackfillStatus({ isin, status: "running", source: BIZNESRADAR_SOURCE_ID });
    try {
      const result = await backfillBiznesradarHistory(inst, today());
      await repo.putBackfillStatus({ isin, status: "done", source: BIZNESRADAR_SOURCE_ID, ...result });
      // Its coupon periods too (the valuation that follows uses them); the daily job retries if this fails.
      if (inst.type === "BOND_CORPORATE")
        await syncCouponTerms(inst, today()).catch((err) => console.error(`coupon periods of ${inst.code}:`, err));
      return { status: "done", ...result };
    } catch (err) {
      await repo.putBackfillStatus({
        isin,
        status: "failed",
        source: BIZNESRADAR_SOURCE_ID,
        note: String((err as Error).message),
      });
      throw err;
    }
  }

  // Foreign bonds of the composite venue (core/prices/foreignMix.ts): IBKR's marks (a year at most: Frankfurt has no
  // history to load, onvista's stopped answering on 2026-12-04), then the composite series over everything its venues
  // hold, the older onvista closes included.
  if (inst.venue === FOREIGN_MIX_VENUE) {
    await repo.putBackfillStatus({ isin, status: "running", source: FOREIGN_MIX_SOURCE });
    const notes: string[] = [];
    try {
      const r = await backfillIbkrHistory(inst, today());
      notes.push(`IBKR: ${r.rows} prices ${r.from} – ${r.to}`);
    } catch (err) {
      notes.push(`IBKR: ${(err as Error).message}`);
    }
    const mix = await rebuildForeignMix(inst, "2000-01-01", today());
    const series = await repo.queryPrices(isin, FOREIGN_MIX_VENUE, "2000-01-01", today());
    const note = [
      ...notes,
      `composite: ${series.length} days, ${mix.written} written`,
      ...mix.disagreements.slice(0, 10),
    ].join("; ");
    if (series.length === 0) {
      await repo.putBackfillStatus({ isin, status: "failed", source: FOREIGN_MIX_SOURCE, note });
      throw new Error(`${inst.code}: no price from any venue (${note})`);
    }
    const result = { from: series[0]!.date, to: series.at(-1)!.date, rows: mix.written, note };
    await repo.putBackfillStatus({ isin, status: "done", source: FOREIGN_MIX_SOURCE, ...result });
    return { status: "done", ...result };
  }

  // IBKR's mark prices (US T-bills): from the first trade, the trade day at its price (IBKR reports from settlement).
  if (inst.sourceIds[IBKR_SOURCE_ID]) {
    await repo.putBackfillStatus({ isin, status: "running", source: IBKR_SOURCE_ID });
    try {
      const result = await backfillIbkrHistory(inst, today());
      await repo.putBackfillStatus({ isin, status: "done", source: IBKR_SOURCE_ID, ...result });
      return { status: "done", ...result };
    } catch (err) {
      await repo.putBackfillStatus({
        isin,
        status: "failed",
        source: IBKR_SOURCE_ID,
        note: String((err as Error).message),
      });
      throw err;
    }
  }

  // Calculated prices (foreign bonds at IBKR without a quote: bills, matured bonds): the whole path from the first trade to maturity, at once.
  if (inst.pricePath?.length) {
    const fetchedAt = new Date().toISOString();
    const items = interpolatePricePath(inst.pricePath).map(
      (p): PriceItem => ({
        PK: `INST#${isin}`,
        SK: `PX#${inst.venue}#${p.date}`,
        isin,
        venue: inst.venue,
        date: p.date,
        open: null,
        high: null,
        low: null,
        close: p.price,
        volume: 0,
        trades: 0,
        turnover: 0,
        traded: true,
        currency: inst.currency,
        source: "calculated",
        fetchedAt,
        status: "final",
      }),
    );
    const rows = await repo.putPrices(items);
    const result = {
      from: items[0]!.date,
      to: items.at(-1)!.date,
      rows,
      note: "calculated: constant yield between your trades and redemption",
    };
    await repo.putBackfillStatus({ isin, status: "done", source: "calculated", ...result });
    return { status: "done", ...result };
  }

  // No source can provide history for this instrument (e.g. Catalyst corporate bonds): say so.
  await repo.putBackfillStatus({
    isin,
    status: "no_history",
    note: "No history source for this instrument; daily collection only",
  });
  return { status: "no_history" };
}

export async function handler(event: BackfillEvent) {
  const isins = [event.isin];
  const revalue = event.revalue ?? true;
  return runJob("backfill", async () => {
    const results: Record<string, unknown> = {};
    let itemsWritten = 0;
    for (const isin of isins) {
      const r = await backfillInstrument(isin);
      results[isin] = r;
      itemsWritten += r.rows ?? 0;
    }
    if (revalue && itemsWritten > 0) await queueValuation({ reason: "backfill", isins });
    return { itemsWritten, note: JSON.stringify(results) };
  });
}
