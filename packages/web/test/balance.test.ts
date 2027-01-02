import { describe, expect, it } from "vitest";
import { balanceOf } from "../src/cashflows/balance.ts";

const row = (total: number) => ({ net: [], total });
const cls = (assetClass: "SHARES" | "BONDS" | "OTHER", total: number) => ({
  assetClass,
  bought: [],
  sold: [],
  totals: { bought: 0, sold: 0 },
  instruments: [],
  ...row(total),
});

describe("the balance of a year's money", () => {
  it("puts what turned negative on the other side, so both sides add up to the same", () => {
    // Withdrew 100, earned 30, paid 5; sold 200 of bonds, bought 150 of shares, cash down 25.
    const b = balanceOf({
      deposits: row(-100),
      income: row(30),
      costs: row(-5),
      cash: row(-25),
      classes: [cls("SHARES", 150), cls("BONDS", -200), cls("OTHER", 0)],
    });
    expect(b.came.map((i) => [i.key, i.value])).toEqual([
      ["income", 30],
      ["BONDS", 200],
      ["CASH", 25],
    ]);
    expect(b.went.map((i) => [i.key, i.value])).toEqual([
      ["SHARES", 150],
      ["deposits", 100],
      ["costs", 5],
    ]);
    expect(b.total).toBe(255);
    expect(b.went.reduce((s, i) => s + i.share, 0)).toBeCloseTo(1);
  });
  it("is empty for a year without a transaction", () => {
    expect(balanceOf({ deposits: row(0), income: row(0), costs: row(0), cash: row(0), classes: [] })).toEqual({
      came: [],
      went: [],
      total: 0,
    });
  });
});
