// Prices: the latest of each instrument, one instrument's history, values entered by hand, and "Update prices".

import {
  APP_SOURCE,
  addDays,
  adjustForSplits,
  formerInstruments,
  isCalendarDate,
  type PriceItem,
  parseManualPrices,
  priceRows,
  retailValueHistory,
  today,
  toReferenceIndex,
  valueBond,
} from "@portfolio/core";
import { Resource } from "sst";
import { invokeAsync, queueValuation, repo } from "../../lib/context.ts";
import { bodyOf, ISIN, json, type Routes } from "../http.ts";

/** "Refresh prices" at most this often. */
const REFRESH_EVERY_MS = 5 * 60_000;

export const pricesRoutes = {
  "GET /prices": async ({ q }) => {
    // Held instruments (latest snapshot): latest price, its date, and the price a year earlier. `?closed=1`: also
    // the instruments traded but held no more (`closed`), with the year up to their last price; never stale.
    const withClosed = q["closed"] === "1";
    const [snap, instruments, txs] = await Promise.all([
      repo.getSnapshot("LATEST"),
      repo.listInstruments(),
      withClosed ? repo.listTransactions() : Promise.resolve([]),
    ]);
    const held = new Set((snap?.holdings ?? []).filter((h) => h.quantity > 0).map((h) => h.isin));
    const former = formerInstruments(txs, held);
    // Currencies held (IBKR cash) have no price of their own: their rates are in the Indicators view.
    const shown = instruments.filter((i) => (held.has(i.isin) || former.has(i.isin)) && i.type !== "CURRENCY");
    const day = today();
    const latest = new Map<string, PriceItem>();
    const yearAgo = new Map<string, PriceItem>();
    await Promise.all(
      shown
        .filter((i) => i.type !== "BOND_RETAIL")
        .map(async (i) => {
          const now = await repo.latestPrice(i.isin, i.venue, day);
          const then = await repo.latestPrice(
            i.isin,
            i.venue,
            addDays(former.has(i.isin) && now ? now.date : day, -365),
          );
          if (now) latest.set(i.isin, now);
          if (then) yearAgo.set(i.isin, then);
        }),
    );
    const rates = new Map((snap?.holdings ?? []).filter((h) => h.rate).map((h) => [h.isin, h.rate!] as const));
    return json(
      200,
      priceRows(shown, latest, yearAgo, day, 7, rates).map((r) => {
        const f = former.get(r.isin);
        return f ? { ...r, stale: false, closed: f } : r;
      }),
    );
  },
  "POST /prices/refresh": async () => {
    // "Refresh prices": starts the Live job (today's quotes, then a revaluation of today). At most one every few
    // minutes, so the sources aren't asked over and over; claimed with one conditional write (two quick clicks
    // can't both start it).
    const held = await repo.claimRefresh(new Date(), REFRESH_EVERY_MS);
    const retryAt = held ? Date.parse(held) + REFRESH_EVERY_MS : 0;
    if (held)
      return json(429, {
        error: `Prices were refreshed less than ${REFRESH_EVERY_MS / 60_000} minutes ago.`,
        retryAt: new Date(retryAt).toISOString(),
      });
    await invokeAsync(Resource.Live.name, {});
    return json(202, { now: new Date().toISOString() });
  },
  "GET /instruments/{isin}/prices": async ({ isin, from, to }) => {
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const inst = await repo.getInstrument(isin);
    if (!inst) return json(404, { error: "Unknown instrument" });
    // Retail bonds aren't traded: their line is the calculated value per bond of your lots (nominal 100).
    if (inst.type === "BOND_RETAIL" && inst.retail) {
      const txs = (await repo.listTransactions()).filter((t) => t.isin === isin);
      const points = retailValueHistory(inst.retail, txs, from, to);
      return json(
        200,
        points.map((p) => ({
          isin,
          venue: "CALC",
          date: p.date,
          close: p.value,
          traded: true,
          currency: inst.currency,
          calculated: true,
        })),
      );
    }
    // On today's share basis: closes before a split are divided by its ratio, so the line has no cliff.
    const prices = adjustForSplits(await repo.queryPrices(isin, inst.venue, from, to), inst.splits);
    // Inflation-linked bonds: the indexed nominal per bond on each day (1000 × index ratio), drawn on its own axis.
    const indexed =
      inst.terms?.couponType === "INDEXED"
        ? { terms: inst.terms, referenceIndex: toReferenceIndex(await repo.listReferenceIndex()) }
        : null;
    return json(
      200,
      prices.map(({ PK: _p, SK: _s, ...rest }) => {
        if (!indexed) return rest;
        const v = valueBond(indexed.terms, rest.date, { referenceIndex: indexed.referenceIndex });
        return { ...rest, nominal: v.problem ? null : v.nominal };
      }),
    );
  },
  "POST /instruments/{isin}/prices": async ({ event, isin }) => {
    // A new value of a hand-valued asset (venue MANUAL): { date, price } per unit in the instrument's currency.
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const inst = await repo.getInstrument(isin);
    if (!inst) return json(404, { error: "Unknown instrument" });
    if (inst.venue !== "MANUAL")
      return json(400, { error: `${inst.code} has a price source; only hand-valued assets take a value here` });
    const body = bodyOf(event) as { date?: unknown; price?: unknown; note?: unknown } | undefined;
    const date = typeof body?.date === "string" ? body.date : "";
    const price = typeof body?.price === "number" ? body.price : NaN;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isCalendarDate(date))
      return json(400, { error: "date: needs a date (YYYY-MM-DD)" });
    if (date > addDays(today(), 1)) return json(400, { error: "date: not in the future" }); // a day ahead: the device may be in another time zone than Warsaw
    if (!(price > 0)) return json(400, { error: "price: needs a positive number" });
    const note = typeof body?.note === "string" && body.note.trim() ? body.note.trim() : undefined;
    const [item] = parseManualPrices(
      JSON.stringify([{ isin, date, price, currency: inst.currency, ...(note ? { note } : {}) }]),
      APP_SOURCE,
    );
    await repo.putPrices([item!]);
    await queueValuation({ reason: "value entered", from: date });
    const { PK: _p, SK: _s, ...out } = item!;
    return json(201, out);
  },
  "DELETE /instruments/{isin}/prices/{date}": async ({ event, isin }) => {
    const date = event.pathParameters?.["date"] ?? "";
    if (!isin || !ISIN.test(isin) || !isCalendarDate(date)) return json(400, { error: "Needs an ISIN and a date" });
    const inst = await repo.getInstrument(isin);
    if (inst?.venue !== "MANUAL") return json(400, { error: "Only values entered by hand can be deleted" });
    const [existing] = await repo.queryPrices(isin, "MANUAL", date, date);
    if (!existing) return json(404, { error: `No value on ${date}` });
    await repo.deletePrice(isin, "MANUAL", date);
    await queueValuation({ reason: "value deleted", from: date });
    return json(200, { isin, date });
  },
} satisfies Routes;
