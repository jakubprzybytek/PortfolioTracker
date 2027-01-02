// Transactions: the list, the form's changes, and their log.

import {
  APP_SOURCE,
  checkManualTransaction,
  ManualTransaction,
  newTransactionId,
  parseManualPrices,
  type TransactionItem,
} from "@portfolio/core";
import type { APIGatewayProxyResultV2 } from "aws-lambda";
import { queueValuation, repo } from "../../lib/context.ts";
import { type TxOut, withoutKeys } from "../data.ts";
import {
  accountParam,
  bodyOf,
  dateParam,
  ISIN,
  issuesOf,
  json,
  type RouteContext,
  type Routes,
  userOf,
} from "../http.ts";

/**
 * Validates a transaction from the form and stores it (new id, or `id` when editing). A buy of a manually valued
 * asset also records its price that day, so it has a value. Then revalues from the earliest day touched.
 */
async function saveTransaction(
  input: unknown,
  by: string,
  existing?: TransactionItem,
): Promise<APIGatewayProxyResultV2> {
  const parsed = ManualTransaction.safeParse(input);
  if (!parsed.success) return json(400, { error: issuesOf(parsed.error) });
  const t = parsed.data;
  const instruments = await repo.listInstruments();
  const problems = checkManualTransaction(t, new Set(instruments.map((i) => i.isin)));
  if (problems.length) return json(400, { error: problems.join("; ") });
  const item: TxOut = { ...t, id: existing?.id ?? newTransactionId(), source: existing?.source ?? APP_SOURCE };
  if (existing && (existing.date !== item.date || existing.account !== item.account))
    await repo.deleteTransaction(existing);
  await repo.putTransactions([item]);
  await repo.putTransactionLog({
    at: new Date().toISOString(),
    action: existing ? "edited" : "added",
    by,
    ...(existing ? { before: withoutKeys(existing) } : {}),
    after: item,
  });
  const inst = t.isin ? instruments.find((i) => i.isin === t.isin) : undefined;
  if (inst?.type === "FUND_MANUAL" && t.type === "BUY" && t.price)
    await repo.putPrices(
      parseManualPrices(JSON.stringify([{ isin: inst.isin, date: t.date, price: t.price }]), APP_SOURCE),
    );
  const from = existing && existing.date < item.date ? existing.date : item.date;
  await queueValuation({ reason: existing ? "transaction edited" : "transaction added", from });
  return json(existing ? 200 : 201, item);
}

/** Changes (PUT) or deletes (DELETE) a transaction. */
async function changeTransaction({ event, q, route }: RouteContext): Promise<APIGatewayProxyResultV2> {
  // ?date= (the stored date; the form sends it) makes the lookup one GetItem instead of a read of the account.
  const id = event.pathParameters?.["id"];
  const account = accountParam(q);
  if (!id || !account) return json(400, { error: "Needs the transaction id and ?account=" });
  const existing = await repo.findTransaction(account, id, q["date"] ? dateParam(q, "date") : undefined);
  if (!existing) return json(404, { error: `No transaction ${id} in ${account}` });
  if (route.startsWith("PUT")) return await saveTransaction(bodyOf(event), userOf(event), existing);
  await repo.deleteTransaction(existing);
  await repo.putTransactionLog({
    at: new Date().toISOString(),
    action: "deleted",
    by: userOf(event),
    before: withoutKeys(existing),
  });
  await queueValuation({ reason: "transaction deleted", from: existing.date });
  return json(200, withoutKeys(existing));
}

export const transactionsRoutes = {
  "GET /transactions": async () => {
    // All transactions, newest first, with the instrument's code, name and type (none for cash movements).
    const [txs, instruments] = await Promise.all([repo.listTransactions(), repo.listInstruments()]);
    const byIsin = new Map(instruments.map((i) => [i.isin, i]));
    const rows = txs.map(({ PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _h, ...rest }) => {
      const inst = rest.isin ? byIsin.get(rest.isin) : undefined;
      return { ...rest, instrument: inst ? { code: inst.code, name: inst.name, type: inst.type } : null };
    });
    rows.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    return json(200, rows);
  },
  "POST /transactions": async ({ event }) => {
    return await saveTransaction(bodyOf(event), userOf(event));
  },
  "PUT /transactions/{id}": changeTransaction,
  "DELETE /transactions/{id}": changeTransaction,
  "GET /transactions/log": async ({ q }) => {
    // The audit trail: the latest changes made in the app (who, when, before and after), newest first.
    const limit = Math.min(Math.max(Number(q["limit"] ?? 50) || 50, 1), 500);
    return json(
      200,
      (await repo.listTransactionLog(limit)).map(({ PK: _p, SK: _s, ...e }) => e),
    );
  },
  "GET /instruments/{isin}/transactions": async ({ isin }) => {
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const txs = (await repo.listTransactions()).filter((t) => t.isin === isin);
    return json(200, txs.map(withoutKeys));
  },
} satisfies Routes;
