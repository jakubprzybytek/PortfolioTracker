// What several topics' routes read or answer with.

import { addDays, type FxHistory, type InterestPeriod, type TransactionItem } from "@portfolio/core";
import { repo } from "../lib/context.ts";

export type TxOut = Omit<TransactionItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">;
export const withoutKeys = ({ PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _h, ...rest }: TransactionItem): TxOut => rest;

export const periodOf = ({
  PK: _p,
  SK: _s,
  updatedAt: _u,
  ...p
}: InterestPeriod & { PK?: unknown; SK?: unknown; updatedAt?: unknown }): InterestPeriod => p;

/** NBP rates of every currency in the transactions (and `more`), from a fortnight before the first one to `to`. */
export async function fxHistoryOf(txs: TransactionItem[], to: string, more: string[] = []): Promise<FxHistory> {
  const first = txs.map((t) => t.date).sort()[0] ?? to;
  const currencies = [...new Set([...txs.flatMap((t) => [t.currency, t.toCurrency ?? "PLN"]), ...more])].filter(
    (c) => c && c !== "PLN",
  );
  return new Map(
    await Promise.all(
      currencies.map(
        async (c) =>
          [
            c,
            (await repo.queryFxRates(c, addDays(first, -14), to)).sort((a, b) => a.date.localeCompare(b.date)),
          ] as const,
      ),
    ),
  );
}
