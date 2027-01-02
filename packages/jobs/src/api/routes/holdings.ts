// The latest valuation: positions, accounts, and a position over time.

import {
  accountSummaries,
  closedPositions,
  type InstrumentLabels,
  positionFlows,
  positionsAt,
  today,
  withZeroGaps,
} from "@portfolio/core";
import { repo } from "../../lib/context.ts";
import { fxHistoryOf } from "../data.ts";
import { accountParam, ISIN, json, type Routes } from "../http.ts";

export const holdingsRoutes = {
  "GET /holdings": async ({ q }) => {
    // `flows`: each position's own cash flows to the snapshot's day (PLN, NBP D-1), for the XIRR of any row or group.
    // `?closed=1`: also the positions held no more (`closed`: realised gain, coupons, open and close dates).
    // `labels`: what's set by hand on an instrument and a snapshot doesn't carry (country, issuer), for the treemap.
    const [snap, txs, instruments] = await Promise.all([
      repo.getSnapshot("LATEST"),
      repo.listTransactions(),
      repo.listInstruments(),
    ]);
    if (!snap) return json(404, { error: "No valuation yet" });
    const fx = await fxHistoryOf(txs, today());
    const flows = positionFlows(txs, snap.date, fx);
    const labels: Record<string, InstrumentLabels> = {};
    for (const i of instruments)
      if (i.country || i.issuer)
        labels[i.isin] = { ...(i.country ? { country: i.country } : {}), ...(i.issuer ? { issuer: i.issuer } : {}) };
    if (q["closed"] !== "1") return json(200, { ...snap, flows, labels });
    const positions = positionsAt(txs, today(), fx);
    return json(200, { ...snap, flows, labels, closed: closedPositions(positions.values(), instruments) });
  },
  "GET /holdings/history": async ({ q, from, to }) => {
    // One position's daily value and cost (`account` + `isin`), or an instrument's total across the accounts
    // that hold it now (`isin` only).
    const id = q["isin"];
    if (!id || !ISIN.test(id)) return json(400, { error: "Invalid ISIN" });
    // Held nowhere now (a closed position): every account that traded it.
    const account = accountParam(q);
    let accounts = account
      ? [account]
      : [
          ...new Set(
            ((await repo.getSnapshot("LATEST"))?.holdings ?? []).filter((h) => h.isin === id).map((h) => h.account),
          ),
        ];
    if (accounts.length === 0)
      accounts = [...new Set((await repo.listTransactions()).filter((t) => t.isin === id).map((t) => t.account))];
    const byDate = new Map<string, { date: string; value: number; cost: number; quantity: number }>();
    for (const a of accounts)
      for (const d of await repo.queryPositionDays(a, id, from, to)) {
        const p = byDate.get(d.date) ?? { date: d.date, value: 0, cost: 0, quantity: 0 };
        p.value = Math.round((p.value + (d.value ?? 0)) * 100) / 100;
        p.cost = Math.round((p.cost + d.cost) * 100) / 100;
        p.quantity += d.quantity;
        byDate.set(d.date, p);
      }
    // Days it wasn't held (sold out and bought back later): zero, not a line across.
    return json(200, withZeroGaps([...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))));
  },
  "GET /accounts": async () => {
    // Per account (latest snapshot): net deposits, value, cash, profit, income, costs, XIRR; total of the complete ones.
    const [snap, txs] = await Promise.all([repo.getSnapshot("LATEST"), repo.listTransactions()]);
    if (!snap) return json(404, { error: "No valuation yet" });
    // Money in other currencies counts at NBP rates (the day before each transaction; base currencies: today too).
    const fx = await fxHistoryOf(
      txs,
      snap.date,
      Object.values(snap.accounts ?? {}).map((a) => a.baseCurrency ?? "PLN"),
    );
    return json(200, { date: snap.date, ...accountSummaries(snap, txs, fx) });
  },
} satisfies Routes;
