import { describe, expect, it } from "vitest";
import type { InstrumentItem, TransactionItem } from "../src/db/items.ts";
import { countryFromIsin, countryOf } from "../src/tax/country.ts";
import { settleDateOf, usualSettlement } from "../src/tax/settle.ts";
import { sectionGSteps, taxReport } from "../src/tax/taxReport.ts";
import { taxModeOf } from "../src/tax/taxMode.ts";
import type { FxHistory } from "../src/valuation/fx.ts";

let n = 0;
const tx = (t: Partial<TransactionItem> & Pick<TransactionItem, "date" | "type" | "amount">): TransactionItem =>
  ({ id: `t${String(++n).padStart(2, "0")}`, account: "IBKR", currency: "USD", source: "test", ...t }) as TransactionItem;
const inst = (isin: string, code: string, type: InstrumentItem["type"] = "BOND_IBKR", currency = "USD") => ({ isin, code, name: `${code} name`, type, currency }) as InstrumentItem;

const BOND = "US91282CMZ15";
const BILL = "US912797ZZ10";
const instruments = [inst(BOND, "T 4¼ 35"), inst(BILL, "B 05/01/26"), inst("PL0000113783", "DS0432", "BOND_LISTED", "PLN")];
const fx: FxHistory = new Map([
  [
    "USD",
    [
      ["2026-01-02", 4.0],
      ["2026-01-06", 4.1],
      ["2026-02-02", 3.95],
      ["2026-03-05", 3.9],
      ["2026-04-30", 3.8],
      ["2026-05-14", 3.7],
      ["2026-11-13", 3.6],
      ["2026-11-30", 3.55],
    ].map(([date, mid]) => ({ date: date as string, mid: mid as number })),
  ],
]);

const txs = [
  tx({ date: "2026-01-05", type: "DEPOSIT", amount: 10000 }),
  // Coupon bond: 5 bought (T+1 → settles 7 Jan), 2 sold with accrued interest, 3 redeemed with their last coupon.
  tx({ date: "2026-01-06", type: "BUY", isin: BOND, quantity: 5, amount: -5050, fee: 5 }),
  tx({ date: "2026-03-05", settleDate: "2026-03-06", type: "SELL", isin: BOND, quantity: 2, amount: 2018, fee: 2 }),
  tx({ date: "2026-03-06", type: "INTEREST", isin: BOND, amount: 12.5, note: "Sales Accrued Interest T 4 1/4 05/15/35" }),
  tx({ date: "2026-05-15", type: "COUPON", isin: BOND, amount: 42.5 }),
  tx({ date: "2026-05-15", type: "TAX", isin: BOND, amount: -12.8, note: "US Tax" }),
  tx({ date: "2026-11-15", type: "COUPON", isin: BOND, amount: 63.75 }),
  tx({ date: "2026-11-16", type: "REDEMPTION", isin: BOND, quantity: 3, amount: 3000 }),
  // Bill: bought for 980 (+1 commission), redeemed at 1000.
  tx({ date: "2026-02-02", type: "BUY", isin: BILL, quantity: 1, amount: -980, fee: 1 }),
  tx({ date: "2026-05-01", type: "REDEMPTION", isin: BILL, quantity: 1, amount: 1000 }),
  tx({ date: "2026-12-01", type: "EXCHANGE", amount: -1000, toAmount: 3600, toCurrency: "PLN" }),
  // A Polish broker's account: not in the report.
  tx({ account: "Bossa", date: "2026-03-01", type: "BUY", isin: "PL0000113783", quantity: 10, amount: -1000, currency: "PLN" }),
  tx({ account: "Bossa", date: "2026-04-01", type: "SELL", isin: "PL0000113783", quantity: 10, amount: 1100, currency: "PLN" }),
];

describe("taxReport", () => {
  const report = taxReport({ transactions: txs, instruments, accounts: [{ account: "IBKR", taxMode: "SELF" }, { account: "IKE Bossa" }], fx });
  const y = report.years[0]!;

  it("lists every account with its mode, set or by the rule; only yours are declared", () => {
    expect(report.accounts).toEqual([
      { account: "Bossa", taxMode: "BROKER", set: false },
      { account: "IBKR", taxMode: "SELF", set: true },
      { account: "IKE Bossa", taxMode: "TAX_FREE", set: false },
    ]);
    expect(report.years.map((x) => x.year)).toEqual([2026]);
    expect(y.sales.map((s) => s.account)).toEqual(["IBKR"]);
  });

  it("section C: a sale at its settlement day's rate, accrued interest in the proceeds, FIFO cost at the purchase's settlement rate", () => {
    const s = y.sales[0]!;
    expect(s).toMatchObject({ settleDate: "2026-03-06", accruedInterest: 12.5, country: "US" });
    expect(s.proceeds).toMatchObject({ amount: 2032.5, rate: 3.9, rateDate: "2026-03-05", pln: 7926.75 });
    expect(s.lots).toMatchObject([{ settleDate: "2026-01-07", quantity: 2, cost: { amount: 2022, rate: 4.1, pln: 8290.2 } }]);
    expect(s.cost).toBe(8298); // 8290.20 + the sale's 2 USD commission × 3.90
    expect(s.income).toBe(-371.25);
    expect(y.sectionC).toEqual({ proceeds: 7926.75, costs: 8298, income: 0, loss: 371.25, base: 0, tax: 0 });
    expect(y.countries).toEqual([{ country: "US", proceeds: 7926.75, costs: 8298, income: -371.25 }]);
  });

  it("section G: a coupon gross, US tax not credited; the bill's discount at one rate; a redemption with its last coupon floored at zero", () => {
    const byKind = Object.fromEntries(y.income.map((i) => [i.kind, i]));
    expect(byKind["COUPON"]).toMatchObject({ date: "2026-05-15", income: 157.25, tax: 29.88, foreignTax: 47.36, credit: 0 });
    expect(byKind["COUPON"]!.problems[0]).toMatch(/treaty/);
    expect(byKind["DISCOUNT"]).toMatchObject({ income: 76, tax: 14.44, discount: { amount: 20, rate: 3.8, pln: 76 } });
    const r = byKind["REDEMPTION"]!;
    expect(r.parts.map((p) => [p.label, p.value.pln])).toEqual([
      ["Repaid", 10800],
      ["Last coupon (2026-11-15)", 229.5],
    ]);
    expect(r).toMatchObject({ income: 0, loss: -1405.8, tax: 0 });
    expect(y.income.filter((i) => i.kind === "COUPON")).toHaveLength(1); // the last coupon is the redemption's
    expect(y.sectionG).toEqual({ abroad: { income: 233.25, tax: 44.32, credit: 0, due: 44.32 }, poland: { income: 0, tax: 0 } });
  });

  it("section G step by step: each income, their sum, 19 % up to the grosz, the credit, the difference, to pay in full złoty", () => {
    const s = sectionGSteps(y);
    expect(s.abroad.items.map((i) => [i.kind, i.income])).toEqual([
      ["DISCOUNT", 76],
      ["COUPON", 157.25],
      ["REDEMPTION", 0],
    ]);
    expect(s.abroad).toMatchObject({ income: 233.25, exactTax: 44.3175, tax: 44.32, credit: 0, due: 44.32 });
    expect(s.abroad.credits.map((c) => [c.withheld, c.cap, c.credited, c.none])).toEqual([[47.36, 29.88, 0, "the treaty exempts US interest: reclaim it from the IRS"]]);
    expect([s.abroad.income, s.abroad.tax, s.abroad.credit, s.abroad.due]).toEqual([y.sectionG.abroad.income, y.sectionG.abroad.tax, y.sectionG.abroad.credit, y.sectionG.abroad.due]);
    expect(s.poland).toMatchObject({ items: [], income: 0, tax: 0, due: 0 });
    expect(s.toPay).toEqual({ sectionC: 0, sectionG: 44.32, total: 44 });
  });

  it("PIT-36: dollars paid out for bonds, tax and pesos… realise their NBP value minus their FIFO cost", () => {
    expect(y.currency.map((c) => [c.what, c.proceeds, c.cost, c.result]).reverse()).toEqual([
      ["paid for T 4¼ 35", 20725.5, 20220, 505.5],
      ["paid for B 05/01/26", 3874.95, 3924, -49.05],
      ["tax withheld", 47.36, 51.2, -3.84],
      ["exchanged for PLN", 3600, 4000, -400],
    ]);
    expect(y.currencyTotals).toEqual({ proceeds: 28247.81, costs: 28195.2, income: 52.61 });
    expect(report.problems).toEqual([]);
  });
});

describe("tax helpers", () => {
  it("country from the ISIN, except international codes; set by hand wins", () => {
    expect(countryFromIsin("US91282CMZ15")).toBe("US");
    expect(countryFromIsin("XS1234567890")).toBeUndefined();
    expect(countryOf({ isin: "XS1234567890", country: "MX" })).toBe("MX");
  });

  it("settlement: USD T+1 skipping US holidays, EUR T+2 skipping TARGET days, reported day wins", () => {
    expect(usualSettlement("2026-07-02", "USD")).toBe("2026-07-06"); // 3 July: Independence Day observed
    expect(usualSettlement("2026-04-02", "EUR")).toBe("2026-04-08"); // Good Friday, Easter Monday
    expect(settleDateOf({ type: "SELL", date: "2026-03-05", settleDate: "2026-03-09" }, "USD")).toBe("2026-03-09");
    expect(settleDateOf({ type: "COUPON", date: "2026-03-05" }, "USD")).toBe("2026-03-05");
  });

  it("tax mode by the rule: IKE/IKZE tax-free, others a Polish broker", () => {
    expect(taxModeOf("IKZE mBank", [])).toBe("TAX_FREE");
    expect(taxModeOf("IBKR", [])).toBe("BROKER");
  });
});
