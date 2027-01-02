// A year's money as two equal sides (sources and uses): what's positive on one side when negative moves to the other
// (more shares sold than bought = money that came from shares; cash that shrank = money taken from cash).

import type { MoneyFlow } from "@portfolio/core";
import type { AssetClass } from "@portfolio/core/valuation/history";

export type MoneyKey = "deposits" | "income" | "costs" | AssetClass;

/** Each kind of money's colour (ui/base.css), the same wherever it's drawn. */
export const MONEY_COLORS: Record<MoneyKey, string> = {
  deposits: "var(--cf-in)",
  income: "var(--cf-income)",
  costs: "var(--cf-costs)",
  SHARES: "var(--mix-shares)",
  BONDS: "var(--mix-bonds)",
  OTHER: "var(--mix-other)",
  CASH: "var(--mix-cash)",
};

export interface BalanceItem {
  key: MoneyKey;
  label: string;
  /** What the label means, for the tooltip. */
  hint: string;
  value: number;
  /** Of its side, 0–1. */
  share: number;
}

const CAME: [MoneyKey, string, string][] = [
  ["deposits", "Deposits", "Deposits less withdrawals"],
  ["income", "Coupons, dividends, interest", "Income received, after the tax withheld"],
  ["SHARES", "Shares sold", "Sales of shares less purchases"],
  ["BONDS", "Bonds sold or redeemed", "Sales and redemptions of bonds less purchases"],
  ["OTHER", "Other assets sold", "Sales of other assets less purchases"],
  ["CASH", "Cash held before", "By how much cash in the accounts went down"],
  ["costs", "Exchange gain", "Currency exchanges against the NBP rate, less fees and tax"],
];
const WENT: [MoneyKey, string, string][] = [
  ["SHARES", "Shares", "Purchases of shares (fees included) less sales"],
  ["BONDS", "Bonds", "Purchases of bonds (fees included) less sales and redemptions"],
  ["OTHER", "Other", "Purchases of other assets (fees included) less sales"],
  ["CASH", "Kept in cash", "By how much cash in the accounts went up"],
  ["deposits", "Withdrawn", "Withdrawals less deposits"],
  [
    "costs",
    "Fees, tax, exchange loss",
    "Fees and taxes charged on their own, and currency exchanges against the NBP rate",
  ],
  ["income", "Interest paid", "Interest and coupons paid less received"],
];

export function balanceOf(m: Pick<MoneyFlow, "deposits" | "income" | "costs" | "cash" | "classes">): {
  came: BalanceItem[];
  went: BalanceItem[];
  total: number;
} {
  /** Signed: money that came from it. */
  const from: Record<MoneyKey, number> = {
    deposits: m.deposits.total,
    income: m.income.total,
    costs: m.costs.total,
    CASH: -m.cash.total,
    SHARES: 0,
    BONDS: 0,
    OTHER: 0,
  };
  for (const c of m.classes) from[c.assetClass] = -c.total;
  const side = (order: typeof CAME, sign: 1 | -1) => {
    const items = order
      .map(([key, label, hint]) => ({ key, label, hint, value: sign * from[key] }))
      .filter((i) => i.value >= 0.005);
    const total = items.reduce((s, i) => s + i.value, 0);
    return { total, items: items.map((i) => ({ ...i, share: i.value / total })) };
  };
  const came = side(CAME, 1);
  return { came: came.items, went: side(WENT, -1).items, total: came.total };
}
