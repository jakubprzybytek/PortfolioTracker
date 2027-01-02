// Sales, what to declare, and who settles each account's tax.

import {
  ACCOUNT_NAME,
  addDays,
  defaultTaxMode,
  pitYears,
  positionsAt,
  salesOf,
  TAX_MODES,
  type TaxMode,
  taxReport,
  today,
} from "@portfolio/core";
import { repo } from "../../lib/context.ts";
import { fxHistoryOf } from "../data.ts";
import { bodyOf, json, type Routes } from "../http.ts";

export const taxRoutes = {
  "GET /sales": async () => {
    // Every sale, redemption and write-off with its FIFO pairs (newest first), and per year the PIT-38 summary.
    const [txs, instruments, accounts] = await Promise.all([
      repo.listTransactions(),
      repo.listInstruments(),
      repo.listAccounts(),
    ]);
    const sales = salesOf(positionsAt(txs, today(), await fxHistoryOf(txs, today())).values(), instruments, accounts);
    return json(200, { sales, years: pitYears(sales) });
  },
  "GET /tax": async () => {
    // What to declare per year for the accounts whose tax you settle yourself (PIT-38 C and G, PIT/ZG, PIT-36 currency),
    // and every account's tax mode. NBP rates from two weeks before the first transaction (D-1 of settlement days).
    const [txs, instruments, accounts] = await Promise.all([
      repo.listTransactions(),
      repo.listInstruments(),
      repo.listAccounts(),
    ]);
    const fx = await fxHistoryOf(txs, addDays(today(), 7));
    return json(200, taxReport({ transactions: txs, instruments, accounts, fx }));
  },
  "PUT /accounts/{account}/tax-mode": async ({ event }) => {
    // { taxMode }: who settles the account's tax; the rule's mode (or null) clears it. Read at request time, nothing revalued.
    const raw = event.pathParameters?.["account"] ?? "";
    let account = raw;
    try {
      account = decodeURIComponent(raw); // a space comes as %20
    } catch {
      /* already decoded */
    }
    if (!ACCOUNT_NAME.test(account)) return json(400, { error: "Invalid account name" });
    const body = bodyOf(event) as { taxMode?: unknown } | undefined;
    const wanted = body?.taxMode ?? null;
    if (wanted !== null && !TAX_MODES.includes(wanted as TaxMode))
      return json(400, { error: `taxMode: one of ${TAX_MODES.join(", ")} (or null: the rule)` });
    const known = (await repo.listAccounts()).find((a) => a.account === account);
    if (!known && !(await repo.listTransactions()).some((t) => t.account === account))
      return json(404, { error: `No account ${account}` });
    const rule = defaultTaxMode(account);
    const taxMode = wanted === null || wanted === rule ? undefined : (wanted as TaxMode);
    await repo.putAccounts([
      {
        account,
        ...(known?.baseCurrency ? { baseCurrency: known.baseCurrency } : {}),
        ...(taxMode ? { taxMode } : {}),
      },
    ]);
    return json(200, { account, taxMode: taxMode ?? rule, set: !!taxMode });
  },
} satisfies Routes;
