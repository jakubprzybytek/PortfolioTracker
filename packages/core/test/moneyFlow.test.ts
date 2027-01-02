import { describe, expect, it } from "vitest";
import { moneyFlow } from "../src/cashflows/moneyFlow.ts";
import type { TransactionItem } from "../src/db/items.ts";

let n = 0;
const tx = (
  account: string,
  date: string,
  type: TransactionItem["type"],
  amount: number,
  more: Partial<TransactionItem> = {},
): TransactionItem =>
  ({
    PK: `ACCT#${account}`,
    SK: `TX#${date}#${++n}`,
    id: String(n),
    account,
    date,
    type,
    amount,
    currency: "PLN",
    source: "test",
    ...more,
  }) as TransactionItem;

const instruments = [
  { isin: "ETF", code: "SPXS", name: "S&P 500 UCITS ETF", type: "ETF" },
  { isin: "BETF", code: "CORP", name: "Corporate Bond UCITS ETF", type: "ETF" },
  { isin: "EDO", code: "EDO0935", name: "EDO0935", type: "BOND_RETAIL" },
  { isin: "FLAT", code: "FLAT", name: "Flat", type: "FUND_MANUAL" },
  { isin: "EURO", code: "EUR", name: "Euro", type: "CURRENCY" },
];
const fx = new Map([
  [
    "EUR",
    [
      { date: "2026-02-27", mid: 4.2 },
      { date: "2026-03-10", mid: 4.3 },
    ],
  ],
]);

const txs = [
  tx("A", "2025-05-05", "DEPOSIT", 1000),
  tx("A", "2025-05-06", "BUY", -600, { isin: "EDO", quantity: 6 }),
  tx("A", "2026-01-05", "DEPOSIT", 10000),
  tx("A", "2026-01-06", "BUY", -4000, { isin: "ETF", quantity: 4, fee: 10 }),
  tx("A", "2026-01-07", "BUY", -3000, { isin: "BETF", quantity: 3 }),
  tx("A", "2026-02-01", "COUPON", 50, { isin: "EDO" }),
  tx("A", "2026-02-02", "REDEMPTION", 620, { isin: "EDO", quantity: 6 }),
  tx("A", "2026-02-03", "TAX", -9),
  tx("A", "2026-06-01", "WITHDRAWAL", -500),
  tx("B", "2026-03-01", "DEPOSIT", 5000),
  tx("B", "2026-03-02", "EXCHANGE", -4300, { toAmount: 1000, toCurrency: "EUR" }),
  tx("B", "2026-03-11", "BUY", -100, { isin: "ETF", quantity: 1, currency: "EUR", fee: 1 }),
  tx("B", "2026-03-12", "BUY", -200, { isin: "EURO", quantity: 50 }),
  tx("B", "2026-03-13", "SPLIT", 0, { isin: "ETF", ratio: 2 }),
];
const of = (r: ReturnType<typeof moneyFlow>, c: string) => r.classes.find((x) => x.assetClass === c)!;

describe("money flow by asset class", () => {
  const r = moneyFlow(txs, instruments, 2026, fx);

  it("sums what was bought (fees in) less what was sold or redeemed, per class and month", () => {
    expect(of(r, "SHARES").net.slice(0, 3)).toEqual([4010, 0, 434.3]); // 101 EUR at the 4.3 of the day before
    expect(of(r, "SHARES").total).toBe(4444.3);
    const bonds = of(r, "BONDS"); // a bond ETF is bonds
    expect(bonds.totals).toEqual({ bought: 3000, sold: 620 });
    expect(bonds.net.slice(0, 2)).toEqual([3000, -620]);
    expect(of(r, "OTHER").total).toBe(0);
  });

  it("lists a class's instruments, the largest turnover first", () => {
    expect(of(r, "BONDS").instruments.map((i) => [i.code, i.total])).toEqual([
      ["CORP", 3000],
      ["EDO0935", -620],
    ]);
  });

  it("keeps income and costs apart; an exchange's loss against the NBP rate is a cost, buying currency is not a flow", () => {
    expect(r.deposits.total).toBe(14500);
    expect(r.income.total).toBe(50);
    expect(r.costs.net.slice(1, 3)).toEqual([-9, -100]); // tax; 4300 PLN for 1000 EUR worth 4200
  });

  it("balances: what came in equals what went into the classes and cash, every month and year", () => {
    r.cash.net.forEach((cash, i) => {
      expect(cash + r.classes.reduce((s, c) => s + c.net[i]!, 0)).toBeCloseTo(
        r.deposits.net[i]! + r.income.net[i]! + r.costs.net[i]!,
        2,
      );
    });
    expect(r.byYear.map((y) => y.year)).toEqual([2025, 2026]);
    expect(r.byYear[0]).toEqual({
      year: 2025,
      deposits: 1000,
      income: 0,
      costs: 0,
      SHARES: 0,
      BONDS: 600,
      OTHER: 0,
      CASH: 400,
    });
    expect(r.byYear[1]).toMatchObject({ SHARES: 4444.3, BONDS: 2380, CASH: r.cash.total, deposits: 14500 });
  });

  it("counts one account alone, still offering every account", () => {
    const b = moneyFlow(txs, instruments, 2026, fx, "B");
    expect(b.accounts).toEqual(["A", "B"]);
    expect(b.deposits.total).toBe(5000);
    expect(of(b, "BONDS").total).toBe(0);
    expect(b.byYear.map((y) => y.year)).toEqual([2026]);
  });

  it("leaves out a transaction without an NBP rate and says so", () => {
    const x = moneyFlow([tx("A", "2026-01-02", "BUY", -5, { isin: "ETF", currency: "USD" })], instruments, 2026, fx);
    expect(x.missingRates).toEqual(["2026-01-02 A -5 USD"]);
    expect(of(x, "SHARES").total).toBe(0);
  });
});
